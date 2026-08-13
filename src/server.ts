import { env } from "./config/env.js";
import Fastify from "fastify";

const app = Fastify({ logger: true });

app.get("/health", async () => ({ status: "ok" }));

const { port, host } = env;

app.listen({ port, host }).catch((err) => {
  app.log.error(err);
  process.exit(1);
});
