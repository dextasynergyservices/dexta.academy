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

export function contract(app: NestExpressApplication) {
	const options = new DocumentBuilder()
		.setTitle("DEXTA Academy")
		.setDescription("Public health checks for the DEXTA API.")
		.setVersion("1.0.0")
		.addServer("/")
		.addTag("Health", "Operational status")
		.build();
	return SwaggerModule.createDocument(app, options);
}
export async function createApp() {
	const env = config(process.env);
	const app = await NestFactory.create<NestExpressApplication>(AppModule, {
		bufferLogs: true,
		bodyParser: false,
		abortOnError: false,
	});
	app.useLogger(app.get(Logger));
	app.set("trust proxy", env.TRUST_PROXY_HOPS || false);
	app.disable("x-powered-by");
	app.enableShutdownHooks();
	app.setGlobalPrefix("api/v1", { exclude: ["health/live", "health/ready"] });
	app.use(helmet());
	app.use((req: Request, res: Response, next: NextFunction) => {
		const id = randomUUID();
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
		exposedHeaders: ["X-Request-Id"],
	});
	app.useBodyParser("json", { limit: "256kb" });
	app.useBodyParser("urlencoded", { limit: "64kb", extended: false });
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
