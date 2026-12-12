/**
 * route-test — a minimal Pi extension used to verify extension wiring.
 *
 * This is NOT the routing plugin. It has no policy and never chooses a model
 * automatically. It only proves two APIs work in this repository:
 *
 *   1. `pi.registerCommand()` registers a slash command.
 *   2. `pi.setModel()` switches the current session's active model.
 *
 * Usage inside Pi:
 *
 *   /route-test                  list the models Pi can see
 *   /route-test list             same
 *   /route-test current          show the active model
 *   /route-test <provider>/<id>  switch to that model
 *   /route-test <id>             switch by unique bare id or name
 *
 * API references inspected before writing this file:
 *   docs/extensions.md    (registerCommand, ExtensionCommandContext, setModel)
 *   docs/rpc-commands.md  (prompt handles extension commands, get_commands)
 *   examples/extensions/preset.ts (setModel usage)
 *
 * The extension is unverified until the commands in the test log have run.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const MAX_LISTED = 20;

function label(model: { provider: string; id: string }): string {
	return `${model.provider}/${model.id}`;
}

function detail(model: { name?: string }): string {
	return model.name ? ` (${model.name})` : "";
}

export default function routeTest(pi: ExtensionAPI) {
	// Proof that the extension loaded and a session event reaches it.
	pi.on("session_start", (_event, ctx) => {
		ctx.ui.notify("route-test loaded. Try /route-test list", "info");
	});

	// Makes a switch observable without inspecting Pi's own state.
	pi.on("model_select", (event, ctx) => {
		const from = event.previousModel ? label(event.previousModel) : "none";
		ctx.ui.notify(`route-test: model changed ${from} -> ${label(event.model)} (${event.source})`, "info");
	});

	pi.registerCommand("route-test", {
		description: "Test extension: list models or switch to one (no routing logic)",
		handler: async (args, ctx) => {
			const input = args.trim();

			if (!input || input === "list") {
				const models = ctx.modelRegistry.getAvailable();
				if (models.length === 0) {
					ctx.ui.notify("route-test: no models available", "warning");
					return;
				}

				const shown = models.slice(0, MAX_LISTED).map((model) => `${label(model)}${detail(model)}`);
				const more = models.length > shown.length ? `\n... ${models.length - shown.length} more` : "";
				const active = ctx.model ? `\nactive: ${label(ctx.model)}` : "\nactive: none";
				ctx.ui.notify(`route-test: ${models.length} model(s)${active}\n${shown.join("\n")}${more}`, "info");
				return;
			}

			if (input === "current") {
				ctx.ui.notify(ctx.model ? `route-test: active model is ${label(ctx.model)}` : "route-test: no active model", "info");
				return;
			}

			// Resolve provider/id, or a unique bare id/name.
			const slash = input.indexOf("/");
			let target = slash > 0 ? ctx.modelRegistry.find(input.slice(0, slash), input.slice(slash + 1)) : undefined;

			if (!target) {
				const matches = ctx.modelRegistry.getAvailable().filter((model) => model.id === input || model.name === input);
				if (matches.length > 1) {
					ctx.ui.notify(
						`route-test: "${input}" matches ${matches.length} models (${matches.map(label).join(", ")}); use provider/id`,
						"warning",
					);
					return;
				}
				target = matches[0];
			}

			if (!target) {
				ctx.ui.notify(`route-test: model "${input}" not found; run /route-test list`, "error");
				return;
			}

			const ok = await pi.setModel(target);
			if (ok) {
				ctx.ui.notify(`route-test: switched to ${label(target)}${detail(target)}`, "info");
			} else {
				ctx.ui.notify(`route-test: Pi refused ${label(target)} (no credentials for that provider?)`, "warning");
			}
		},
	});
}
