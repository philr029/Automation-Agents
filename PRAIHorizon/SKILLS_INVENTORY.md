# Skills and integrations inventory

Recorded during the discovery phase and updated as work went on. "Used" means it was actually invoked.

## Requested but not available

| Requested | Result |
| --- | --- |
| "My skills from ChatGPT for my logo designs" | **Not accessible.** ChatGPT skills, custom GPTs and their files live in a ChatGPT account, which this environment cannot reach. Nothing was imported and nothing here claims to be. |
| Existing PR AI logos and brand files | **Not found.** Searched the repository, Google Drive and Notion. Notion contained only a note that logos are made with ChatGPT image generation; no files. A temporary text wordmark is used instead. |
| Sibling PR AI projects in this repository (`leadflow/`, `wealthos/`, `PRAIWallpaperStudio/`) | **Checked after merging `main`.** Their `public/brand/` folders hold placeholder typeset wordmarks only, and their READMEs state that no official PR AI logo was ever supplied. Horizon's temporary wordmark follows the same approach. `PRAIWallpaperStudio/` was an earlier, separate wallpaper app that Horizon replaced; it was removed from the repository in December 2026 and shares no code with Horizon. |

To bring the logos in: export them from ChatGPT (SVG or PNG at 1024 px or larger) and add them to the repository or the Figma Brand page.

## Used

| Skill / integration | Why |
| --- | --- |
| Figma MCP (`use_figma`, `create_new_file`, `get_screenshot`) | Built the whole design file: variables, styles, components, screens, prototype |
| `figma-use` | Required rules for writing to Figma through the Plugin API |
| `figma-create-new-file` | Created the file in the user's team drafts |
| `figma-generate-library` | Structure for variables, modes, styles and component sets |
| `figma-generate-design` | Assembling screens from the components |
| `figma-add-prototyping` | Wiring the 26 prototype interactions |
| Figma `upload_assets` | Placed 14 real wallpaper renders into the artwork components. First attempt was blocked by the network policy; it worked after the owner approved an environment allowing `mcp.figma.com` |
| Docker (`swift:6.1-noble`) | Building and testing the Swift package on Linux |
| Python + numpy + Pillow | Rendering the wallpapers |
| Google Drive search, Notion context | Looking for brand assets (none found) |
| GitHub (`gh api`) | Branch, pull request |

## Available but not used, and why

| Skill | Reason |
| --- | --- |
| `hawkscan` (DAST) | Scans running web applications. Horizon is a native app with no web target, and no API key was configured. Not applicable. |
| `superpowers:brainstorming` | It gathers requirements by asking questions; the brief said to proceed without them. The brief's instruction took precedence. |
| `figma-swiftui`, `figma-design-to-code` | The SwiftUI was written directly from the same tokens; no round trip from Figma was needed. |
| Figma `generate_image`, Higgsfield, Canva, Adobe | Would create artwork or cost credits. All artwork was made procedurally at no cost. |

## Repository instructions found

No `CLAUDE.md`, `AGENTS.md` or `SKILL.md` existed for Horizon before this work. The repository's other content was treated as unrelated and left untouched.

## Not available in this environment

- macOS, Xcode, iOS Simulator: no compile, run, UI test or screenshot of the app.
- Apple Developer account: no signing, TestFlight or App Store Connect.
