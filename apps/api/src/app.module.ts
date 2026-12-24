import { OperationsController } from "./operations.controller.js";
import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { SentryModule } from "@sentry/nestjs/setup";
import { LoggerModule } from "nestjs-pino";
import { config } from "./config.js";
import { DatabaseModule } from "./database.module.js";
import { AssessmentsModule } from "./modules/assessments/assessments.module.js";
import { CohortsModule } from "./modules/cohorts/cohorts.module.js";
import { WorkshopsModule } from "./modules/workshops/workshops.module.js";
import { CommunityModule } from "./modules/community/community.module.js";
import { ContentModule } from "./modules/content/content.module.js";
import { EnrollmentsModule } from "./modules/enrollments/enrollments.module.js";
import { FilesModule } from "./modules/files/files.module.js";
import { HealthModule } from "./modules/health/health.module.js";
import { IdentityModule } from "./modules/identity/identity.module.js";
import { LearningModule } from "./modules/learning/learning.module.js";
import { MailModule } from "./modules/mail/mail.module.js";
import { NotificationsModule } from "./modules/notifications/notifications.module.js";
import { ProgramsModule } from "./modules/programs/programs.module.js";
import { ProjectsModule } from "./modules/projects/projects.module.js";
import { ReleasesModule } from "./modules/releases/releases.module.js";
import { TeamsModule } from "./modules/teams/teams.module.js";

const env = config(process.env);
@Module({
	imports: [
		SentryModule.forRoot(),
		LoggerModule.forRoot({
			pinoHttp: {
				level: env.NODE_ENV === "test" ? "silent" : env.LOG_LEVEL,
				genReqId(request) {
					return request.id;
				},
				serializers: {
					req: ({ id, method }) => ({ id, method }),
					res: ({ statusCode }) => ({ statusCode }),
					err: () => ({ message: "Request failed" }),
				},
				autoLogging: false,
				redact: {
					paths: [
						"authorization",
						"cookie",
						"email",
						"password",
						"token",
						"body",
						"headers",
						"query",
						"url",
						"*.password",
						"*.email",
						"*.token",
						"*.body",
						"*.headers",
						"*.query",
						"*.url",
						...[
							"grade",
							"answer",
							"chat",
							"signedUrl",
							"cookie",
							"authorization",
							"messageBody",
						].flatMap((key) => [key, `*.${key}`]),
					],
					remove: true,
				},
				transport:
					env.NODE_ENV === "development" && process.env.LOG_JSON !== "true"
						? { target: "pino-pretty" }
						: undefined,
			},
		}),
		ThrottlerModule.forRoot([{ ttl: 60000, limit: 120 }]),
		HealthModule,
		DatabaseModule,
		MailModule,
		IdentityModule,
		FilesModule,
		ProgramsModule,
		ProjectsModule,
		TeamsModule,
		CommunityModule,
		NotificationsModule,
		CohortsModule,
		WorkshopsModule,
		EnrollmentsModule,
		ContentModule,
		ReleasesModule,
		AssessmentsModule,
		LearningModule,
	],
	controllers: [OperationsController],
	providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
