import { localFixtureSignIn } from "./scripts/testing/local-signin-plugin.ts";
import { defineConfig } from "vite";
import vinext from "vinext";
import typegpu from "unplugin-typegpu/vite";
import stylex from "@stylexjs/unplugin";
export default defineConfig({
  plugins: [
    localFixtureSignIn(),
    typegpu(),
    stylex.vite(),
    vinext({
      react: {
        babel: { plugins: [["babel-plugin-react-compiler", { target: "19" }]] },
      },
    }),
  ],
  worker: {
    plugins: () => [
      {
        name: "worker-window-typeof",
        configResolved(config) {
          if (!config.isWorker) return;
          // vinext's client define is inherited by Vite's worker build, although
          // DedicatedWorkerGlobalScope has no window. Restore native detection
          // for the worker graph without changing the client environment.
          // Vite resolves worker plugins separately; configEnvironment is not
          // replayed for them, so adjust their cloned client environment here.
          Object.assign(config, {
            environments: {
              ...config.environments,
              client: {
                ...config.environments.client,
                define: {
                  ...config.environments.client.define,
                  "typeof window": JSON.stringify("undefined"),
                },
              },
            },
          });
        },
      },
    ],
  },
});
