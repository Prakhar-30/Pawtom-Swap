import { NotFound } from "../components/NotFound";

export const meta = () => [{ title: "Not found on Pawtom" }];

export default function NotFoundRoute() {
  return <NotFound />;
}
