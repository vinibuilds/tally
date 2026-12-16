import { authConfigFromEnv } from "../src/server/auth";
import { metadataHandler } from "../src/server/mcp";
import { webToNode } from "../src/server/node-adapter";

export default webToNode(
  metadataHandler(authConfigFromEnv(process.env), process.env.FOCUS_SITE_URL),
);
