# Workhuddle docs

| Document                             | Read it for                                                           |
| ------------------------------------ | --------------------------------------------------------------------- |
| [development.md](development.md)     | Setup, commands, tests, migrations, troubleshooting, the "done" list  |
| [architecture.md](architecture.md)   | How the code is organised, the request path, how tenants are isolated |
| [api.md](api.md)                     | Every endpoint, the response format, error codes                      |
| [permissions.md](permissions.md)     | Roles, the permission matrix, member and invitation rules             |
| [database.md](database.md)           | Tables, relationships, indexes, conventions                           |
| [design-system.md](design-system.md) | Tokens, themes, components and how to build a screen                  |
| [decisions.md](decisions.md)         | Why things are the way they are, and where we deviated from the plan  |

Two specs live at the repo root and are the source of truth for scope and look:

- `project.md`: the plan, phases and business rules.
- `DESIGN.md`: the Workhuddle design direction.

Keep these docs in step with the code. A feature is not done until its endpoints, permissions and tables are documented here (see "A feature is done when" in `development.md`).
