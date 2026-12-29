import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import { ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import type { NextFunction, Request, Response } from "express";
import helmet from "helmet";
import { Logger, PinoLogger } from "nestjs-pino";
import { AppModule } from "./app.module.js";
import { config } from "./config.js";
import { reject, SafeErrors } from "./errors.js";
import {
	ChatGateway,
	CommunityAdapter,
} from "./modules/community/community.module.js";
import { MailService } from "./modules/mail/mail.module.js";

export function contract(app: NestExpressApplication) {
	const options = new DocumentBuilder()
		.setTitle("DEXTA Academy")
		.setDescription(
			"Academy identity, files and health. Better Auth and provider callbacks are documented separately.",
		)
		.addCookieAuth("better-auth.session_token")
		.setVersion("1.0.0")
		.addServer("/")
		.addTag("Health", "Operational status")
		.addTag("Identity", "Invitations and membership")
		.addTag("Files", "Private direct object transfers")
		.addTag("Catalogue", "Programs and scoped learning tracks")
		.addTag("Cohorts", "Cohort lifecycle, offerings and schedules")
		.addTag("Workshops", "Track-scoped scheduling and attendance")
		.addTag(
			"Outcomes",
			"Local academic decisions, private certificates and restricted talent cases",
		)
		.addTag("Enrollments", "Roster and cohort membership")
		.addTag("Content", "Drafts and immutable teaching materials")
		.addTag("Projects", "Program project briefs and immutable versions")
		.addTag("Teams", "Team membership, milestones and shared tasks")
		.addTag(
			"Notifications",
			"Scoped inbox, unread count and delivery preferences",
		)
		.addTag("Community", "Scoped channels, history and read markers")
		.addTag(
			"Assessments",
			"Assessment authoring, attempts, grading, evidence and rankings",
		)
		.addTag("Releases", "Availability and overrides")
		.addTag("Learning", "Learner delivery and confirmed progress")
		.build();
	return SwaggerModule.createDocument(app, options);
}
export async function createApp() {
	const env = config(process.env);
	const app = await NestFactory.create<NestExpressApplication>(AppModule, {
		bufferLogs: true,
		bodyParser: false,
		rawBody: true,
		abortOnError: false,
	});
	app.useLogger(app.get(Logger));
	app.useWebSocketAdapter(new CommunityAdapter(app, env.WEB_ORIGIN));
	const gateway = app.get(ChatGateway);
	app.use((req: Request, res: Response, next: NextFunction) => {
		if (
			!["GET", "OPTIONS", "HEAD"].includes(req.method) &&
			/^\/api\/(?:auth|v1\/(auth|roles|teams|enrollments|cohorts|grants|users|access|programs|sessions|releases|staff|members|suspensions))(\/|$)/.test(
				req.path,
			)
		) {
			res.once("finish", () => {
				if (res.statusCode < 400) gateway.revalidate();
			});
		}
		next();
	});
	const mail = app.get(MailService);
	app.set("trust proxy", env.TRUST_PROXY_HOPS || false);
	app.disable("x-powered-by");
	app.enableShutdownHooks();
	app.setGlobalPrefix("api/v1", {
		exclude: [
			"health/live",
			"health/ready",
			"api/auth/*path",
			"api/webhooks/resend",
		],
	});
	app.use(helmet());
	app.use((req: Request, res: Response, next: NextFunction) => {
		const id = randomUUID();
		if (
			req.method === "POST" &&
			/^\/api\/(auth\/|v1\/invitations)/.test(req.path)
		)
			res.once("finish", () => {
				if (res.statusCode < 300) mail.wake();
			});
		req.id = id;
		res.setHeader("X-Request-Id", id);
		// Register before CORS and body parsing so early rejections are correlated too.
		const start = performance.now();
		const operation =
			req.method === "GET" && req.path === "/health/live"
				? "getLiveness"
				: req.method === "GET" && req.path === "/health/ready"
					? "getReadiness"
					: "http";
		res.once("close", () => {
			const statusCode = res.writableFinished ? res.statusCode : 499;
			const level =
				statusCode >= 500 ? "error" : statusCode >= 400 ? "warn" : "info";
			PinoLogger.root[level](
				{
					requestId: id,
					operation,
					statusCode,
					signInFailure: res.locals.signInFailure,
					durationMs: Math.round(performance.now() - start),
					sentryEventId: res.locals.sentryEventId,
				},
				"request completed",
			);
		});
		if (req.headers.origin && req.headers.origin !== env.WEB_ORIGIN)
			return reject(res, 403);
		next();
	});
	app.enableCors({
		origin: env.WEB_ORIGIN,
		credentials: true,
		exposedHeaders: ["X-Request-Id", "ETag"],
	});
	app.use((req: Request, res: Response, next: NextFunction) => {
		if (req.path.startsWith("/api/"))
			res.setHeader("Cache-Control", "no-store");
		next();
	});
	app.useBodyParser("json", { limit: "256kb" });
	app.useBodyParser("urlencoded", { limit: "64kb", extended: false });
	app.use((req: Request, res: Response, next: NextFunction) => {
		if (
			!["GET", "HEAD", "OPTIONS"].includes(req.method) &&
			req.path.startsWith("/api/v1/") &&
			!(
				/^\/api\/v1\/(?:webhooks\/github|internal\/jobs\/(?:outbox-recovery|reminders|risk-rollup|orphan-cleanup))$/.test(
					req.path,
				) &&
				req.method === "POST" &&
				!req.headers.cookie &&
				!req.headers.origin
			) &&
			req.headers.origin !== env.WEB_ORIGIN
		)
			return reject(res, 403);
		next();
	});
	app.use(
		(
			error: { status?: number },
			_req: Request,
			res: Response,
			_next: NextFunction,
		) => reject(res, error.status === 413 ? 413 : 400),
	);
	app.useGlobalPipes(
		new ValidationPipe({
			whitelist: true,
			forbidNonWhitelisted: true,
			transform: true,
			errorHttpStatusCode: 422,
		}),
	);
	app.useGlobalFilters(new SafeErrors());
	if (env.NODE_ENV !== "development") {
		app.use(
			["/api/docs", "/api/openapi.json"],
			(_req: Request, res: Response) => reject(res, 404),
		);
	} else {
		app.use(
			["/api/docs", "/api/openapi.json"],
			(req: Request, res: Response, next: NextFunction) => {
				if (
					!["::1", "127.0.0.1", "::ffff:127.0.0.1"].includes(
						req.socket.remoteAddress ?? "",
					) ||
					req.headers["x-forwarded-for"]
				)
					return reject(res, 404);
				next();
			},
		);
		SwaggerModule.setup("api/docs", app, contract(app), {
			jsonDocumentUrl: "api/openapi.json",
			raw: ["json"],
		});
	}
	const server: Server = app.getHttpServer();
	server.requestTimeout = 30000;
	server.headersTimeout = 10000;
	server.setTimeout(30000);
	return app;
}
