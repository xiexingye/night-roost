import detail from "./detail.html?raw";
import { renderLibraryPage } from "../library-page";

export function GET() {
  return renderLibraryPage("watch", detail);
}
