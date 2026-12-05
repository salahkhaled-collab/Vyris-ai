// Card status colours for project spaces. Kept out of the 3D component so the
// page can use them without pulling three.js into its first load.
export const STATUS_COLOR: Record<string, string> = {
  TODO: "#9c8f7d",
  IN_PROGRESS: "#6e2f3a",
  BLOCKED: "#b42318",
  DONE: "#2f7d54",
  FILE: "#1e1a15",
  DOC: "#5b5146",
};
