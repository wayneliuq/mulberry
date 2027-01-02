import { Link } from "react-router-dom";
import { SectionHeader } from "../features/ui/SectionHeader";
import { copy } from "../features/ui/copy";

const DOCS_URL =
  "https://github.com/wayneliuq/mulberry/blob/main/docs/agent-cli.md";

const commandGroups: Array<{ title: string; lines: string[] }> = [
  {
    title: "Players",
    lines: [
      "players [--ghosts]",
      "player add <name> [--family F] [--ghost on]",
      "player rename <player> <new name>",
    ],
  },
  {
    title: "Games",
    lines: [
      "games [--type T] [--open|--settled]",
      "game new <type> [--name N] [players...]",
      "game show",
      "game ghost [count]",
      "game lock <players...>",
      "game unlock <players...>",
      "game settle",
    ],
  },
  {
    title: "Rounds",
    lines: [
      "round add <type-specific args> [--dry-run]",
      "round list",
      "round delete <n|last>",
    ],
  },
  {
    title: "Basketball, leaderboards and seasons",
    lines: [
      "teams pick [--teams 2-6]",
      "leaderboard [--type T] [--season N]",
      "season [--type basketball|ftl|holdem]",
    ],
  },
];

const roundExamples = [
  "# texas-holdem",
  "round add Ann=+20 Ben=-5",
  "# dixit",
  "round add Ann=3 Ben=0 Cal=5",
  "# fight-the-landlord",
  "round add --landlord Ann --won",
  "# werewolves",
  "round add --wolves Ann --survived Ann --winners werewolf",
  "# basketball",
  "round add --score 21-15",
];

export function AgentCliHelpPage() {
  const help = copy.agentCli;

  return (
    <section className="stack-lg">
      <article className="card stack-sm">
        <SectionHeader
          eyebrow={help.eyebrow}
          title={help.title}
          subtitle={help.subtitle}
          actions={
            <Link to="/admin?tab=tools" className="secondary-button link-button">
              {help.back}
            </Link>
          }
        />
        <p className="muted">
          The agent CLI does everything this site can do from a terminal:
          players, games, locking, rounds for every game type, basketball team
          picking, settlements, leaderboards and seasons. It is built for AI
          agents and scripts, and uses the same scoring code and the same admin
          checks as the site, so its rounds are identical to ones entered here.
        </p>
      </article>

      <article className="card stack-sm">
        <SectionHeader title="Setup" />
        <p className="muted">
          From a clone of the repository, set one variable: the same admin
          password you type into this site. Everything else is built in.
          <code> auth</code> checks the password and <code>help</code> lists
          every command.
        </p>
        <pre className="cli-block">
          <code>{`npm install
echo 'MULBERRY_ADMIN_PASSWORD=<admin password>' >> .env
npm run -s agent -- auth
npm run -s agent -- help`}</code>
        </pre>
        <p className="muted">
          The machine needs network access to Supabase and to this site. Never
          commit the .env file.
        </p>
      </article>

      <article className="card stack-sm">
        <SectionHeader title="Key commands" />
        <p className="muted">
          Run one with <code>npm run -s agent -- &lt;command&gt;</code>, or many
          with <code>npm run -s agent -- shell &lt; commands.txt</code>. Pick a
          game with <code>-g &lt;game&gt;</code> (or <code>-g last</code>), add{" "}
          <code>--json</code> for machine-readable output.
        </p>
        {commandGroups.map((group) => (
          <div key={group.title} className="card-subsection stack-xs">
            <strong>{group.title}</strong>
            <pre className="cli-block">
              <code>{group.lines.join("\n")}</code>
            </pre>
          </div>
        ))}
        <div className="card-subsection stack-xs">
          <strong>Round examples</strong>
          <pre className="cli-block">
            <code>{roundExamples.join("\n")}</code>
          </pre>
        </div>
        <a
          href={DOCS_URL}
          target="_blank"
          rel="noreferrer"
          className="secondary-button link-button"
        >
          {help.fullReference}
        </a>
      </article>
    </section>
  );
}
