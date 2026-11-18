import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { ASSET_REQUEST_KINDS, AssetRequestSchema, type AssetRequest, type Command, type CommandContext } from "./contract";
import { characterCommand, sheetCommand } from "./character/command";
import { addAsset, readManifest, validateManifest } from "./manifest";
import { BACKGROUND_THEMES, makeBackground } from "./providers/backgrounds";
import { realExec, type Exec } from "./providers/exec";
import { findAsset, generateAsset } from "./providers/heygen";
import { makeIcon } from "./providers/icons";
import { makeLogo } from "./providers/logo";

export interface Deps {
  exec: Exec;
}

const slugify = (text: string) => {
  const slug = text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32).replace(/-+$/, "");
  return /^[a-z]/.test(slug) ? slug : `a-${slug}`.slice(0, 32).replace(/-+$/, "");
};

const emit = (value: unknown) => process.stdout.write(JSON.stringify(value) + "\n");

type Handler = (args: string[], ctx: CommandContext) => Promise<unknown>;

function command(handler: Handler): Command {
  return async (args, ctx) => {
    try {
      const result = await handler(args, ctx);
      emit(result);
      const failed = typeof result === "object" && result !== null && ("error" in result || (result as { ok?: boolean }).ok === false);
      return failed ? 1 : 0;
    } catch (e) {
      emit({ error: (e as Error).message });
      return 1;
    }
  };
}

const num = (value: string | undefined) => (value === undefined ? undefined : Number(value));

function parse(args: string[], options: Record<string, { type: "string" }>, positionals: number) {
  const parsed = parseArgs({ args, options, allowPositionals: true });
  if (parsed.positionals.length !== positionals) throw new Error(`expected ${positionals} argument(s), got ${parsed.positionals.length}`);
  return parsed;
}

function requestKind(value: string): AssetRequest["kind"] {
  if (!(ASSET_REQUEST_KINDS as readonly string[]).includes(value)) {
    throw new Error(`unknown kind "${value}". Kinds: ${ASSET_REQUEST_KINDS.join(", ")}`);
  }
  return value as AssetRequest["kind"];
}

function heygenCommand(deps: Deps, run: typeof findAsset): Command {
  return command(async (args, ctx) => {
    const { values, positionals: [kind, text] } = parse(args, { id: { type: "string" } }, 2);
    const req = AssetRequestSchema.parse({ id: values.id ?? slugify(text), kind: requestKind(kind), description: text });
    return addAsset(ctx.cwd, await run(deps.exec, ctx.cwd, ctx.env, { kind: req.kind, id: req.id, text }));
  });
}

export function createCommands(deps: Deps): Record<string, Command> {
  return {
    character: characterCommand,
    sheet: sheetCommand,

    icon: command(async (args, ctx) => {
      const { values, positionals: [name] } = parse(args, { color: { type: "string" }, size: { type: "string" }, id: { type: "string" } }, 1);
      const result = makeIcon(ctx.cwd, name, values.id ?? name, { color: values.color, size: num(values.size) });
      if (!result.found) return { error: `icon not found: ${name}`, suggestions: result.suggestions };
      return addAsset(ctx.cwd, result.asset);
    }),

    background: command(async (args, ctx) => {
      const { values, positionals: [theme] } = parse(
        args, { colors: { type: "string" }, width: { type: "string" }, height: { type: "string" }, id: { type: "string" } }, 1,
      );
      if (!BACKGROUND_THEMES.includes(theme)) throw new Error(`unknown theme "${theme}". Themes: ${BACKGROUND_THEMES.join(", ")}`);
      const asset = makeBackground(ctx.cwd, theme, values.id ?? `bg-${theme}`, {
        colors: values.colors?.split(","), width: num(values.width), height: num(values.height),
      });
      return addAsset(ctx.cwd, asset);
    }),

    logo: command(async (args, ctx) => {
      const { values, positionals: [domain] } = parse(args, { id: { type: "string" } }, 1);
      return addAsset(ctx.cwd, await makeLogo(deps.exec, ctx.cwd, ctx.env, domain, values.id ?? slugify(domain)));
    }),

    find: heygenCommand(deps, findAsset),
    generate: heygenCommand(deps, generateAsset),

    manifest: command(async ([action, file, ...rest], ctx) => {
      if (rest.length) throw new Error("too many arguments");
      if (action === "show") return readManifest(ctx.cwd);
      if (action === "validate") return validateManifest(ctx.cwd);
      if (action === "add") {
        if (!file) throw new Error("usage: manifest add <json-file>");
        return addAsset(ctx.cwd, JSON.parse(fs.readFileSync(path.resolve(ctx.cwd, file), "utf8")));
      }
      throw new Error("usage: manifest add <json-file> | validate | show");
    }),
  };
}

const USAGE = [
  "character <spec.json> [--out dir]",
  "sheet <character-id> | --all",
  "icon <name> [--color #hex] [--size n]",
  "background <theme> [--colors a,b] [--width n --height n]",
  "logo <domain>",
  "find <kind> \"<query>\"",
  "generate <kind> \"<prompt>\"",
  "manifest add <json> | validate | show",
];

export async function main(argv: string[], ctx: CommandContext, commands = createCommands({ exec: realExec })): Promise<number> {
  const [name, ...rest] = argv;
  const run = name !== undefined && Object.hasOwn(commands, name) ? commands[name] : undefined;
  if (!run) {
    ctx.log(`usage: cli.ts <command> ...\n${USAGE.map((u) => `  ${u}`).join("\n")}`);
    emit({ error: `unknown command: ${name ?? "(none)"}`, usage: USAGE });
    return 2;
  }
  try {
    return await run(rest, ctx);
  } catch (e) {
    emit({ error: (e as Error).message });
    return 1;
  }
}

if (typeof require !== "undefined" && require.main === module) {
  main(process.argv.slice(2), { cwd: process.cwd(), env: process.env, log: (line) => console.error(line) }).then(
    (code) => process.exit(code),
  );
}
