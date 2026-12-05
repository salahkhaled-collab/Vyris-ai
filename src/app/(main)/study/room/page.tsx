import { redirect } from "next/navigation";

// ADR 0002: the decorative 3D study room is retired; each group project has a real 3D space.
export default function StudyRoomRetired() {
  redirect("/projects");
}
