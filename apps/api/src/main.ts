import "./instrument.js";
import { createApp } from "./bootstrap.js";
import { config } from "./config.js";
const app = await createApp();
await app.listen(config(process.env).PORT, "0.0.0.0");
