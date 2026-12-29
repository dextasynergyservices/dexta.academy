import { bootstrapAdministrator } from "./first-admin.js";

bootstrapAdministrator()
	.then(() => console.info("Invitation queued. Check mail delivery."))
	.catch(() => {
		console.error(
			"Setup refused. Check environment, existing administrators and pending invitations.",
		);
		process.exitCode = 1;
	});
