# Developer profile

The **About** tab in Settings shows the contents of this folder.

| File | What it is |
|---|---|
| `profile.json` | Name, title, email, OJT assignment, "About Me" text, and About the System: `systemGoal`, `systemFeatures` (one item per feature: title + text) and `systemTrust` |
| `keiphil-guimba.png` | Profile photo (portrait, about 413 × 531 px) |

## Updating

- **Text:** edit `profile.json`. Keep it valid JSON (double quotes, commas between fields).
- **Photo:** replace `keiphil-guimba.png` with a new picture of the same name. To use another file name,
  put it in this folder and update `"photo"` in `profile.json` and the import in
  `client/src/components/settings/DeveloperProfile.jsx`.
- Rebuild the app (`npm run build` in `client/`) so the installed app gets the change.

These files are bundled into the app (imported by Vite) instead of being placed in `client/public/`,
because the installed app opens its pages from disk, where a JSON file cannot be fetched.
