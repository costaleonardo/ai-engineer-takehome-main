import { config } from "dotenv";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const envPath = resolve(__dirname, "../../.env");

config({ path: envPath });

if (!process.env.OPENAI_API_KEY) {
  console.error(
    "Missing required env var OPENAI_API_KEY.\n" +
      "Set it in your .env file before starting the server."
  );
  process.exit(1);
}