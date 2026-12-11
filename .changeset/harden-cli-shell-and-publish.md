---
'create-expo-stack': patch
---

Quote the project name in every shell command, and stop `--publish` from writing the GitHub CLI token into the project's `.git/config`. Publishing now uses `gh repo create --source . --push`, validates the repository name, and only asks for the `delete_repo` scope when an existing repository is being replaced.
