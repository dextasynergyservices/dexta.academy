import {
	DeleteObjectCommand,
	GetObjectCommand,
	HeadObjectCommand,
	PutObjectCommand,
	S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { Injectable, ServiceUnavailableException } from "@nestjs/common";
@Injectable()
export class R2 {
	private client?: S3Client;
	private get s3() {
		const {
			R2_ACCOUNT_ID: id,
			R2_ACCESS_KEY_ID: accessKeyId,
			R2_SECRET_ACCESS_KEY: secretAccessKey,
			R2_BUCKET: bucket,
		} = process.env;
		if (
			!id ||
			!/^[a-f0-9]{32}$/.test(id) ||
			!accessKeyId ||
			!secretAccessKey ||
			!bucket
		)
			throw new ServiceUnavailableException();
		this.client ??= new S3Client({
			endpoint: `https://${id}.r2.cloudflarestorage.com`,
			region: "auto",
			credentials: { accessKeyId, secretAccessKey },
			requestChecksumCalculation: "WHEN_REQUIRED",
			maxAttempts: 2,
		});
		return this.client;
	}
	private key(Key: string) {
		return { Bucket: process.env.R2_BUCKET, Key };
	}
	put(key: string, mime: string, bytes: number, checksum: string) {
		return getSignedUrl(
			this.s3,
			new PutObjectCommand({
				...this.key(key),
				ContentType: mime,
				ContentLength: bytes,
				IfNoneMatch: "*",
				Metadata: { sha256: checksum },
			}),
			{
				expiresIn: 300,
				signableHeaders: new Set([
					"content-type",
					"content-length",
					"if-none-match",
				]),
				unhoistableHeaders: new Set(["x-amz-meta-sha256"]),
			},
		);
	}
	async certificate(key: string, pdf: Buffer) {
		await this.s3.send(
			new PutObjectCommand({
				...this.key(key),
				Body: pdf,
				ContentType: "application/pdf",
				CacheControl: "private, no-store",
				IfNoneMatch: "*",
			}),
			{ abortSignal: AbortSignal.timeout(8000) },
		);
	}
	head(key: string) {
		return this.s3.send(new HeadObjectCommand(this.key(key)), {
			abortSignal: AbortSignal.timeout(6000),
		});
	}
	get(key: string) {
		return getSignedUrl(
			this.s3,
			new GetObjectCommand({
				...this.key(key),
				ResponseContentDisposition: "attachment",
				ResponseContentType: "application/octet-stream",
			}),
			{ expiresIn: 60 },
		);
	}
	remove(key: string) {
		return this.s3.send(new DeleteObjectCommand(this.key(key)), {
			abortSignal: AbortSignal.timeout(3000),
		});
	}
	onModuleDestroy() {
		this.client?.destroy();
	}
}
