import { logoSvg } from "@/lib/logo-loader";

/** 靜止的 LOGO。會動的版本是 LogoLoader。 */
export function LogoMark({ id }: { id: string }) {
  return <span className="ll-still block" dangerouslySetInnerHTML={{ __html: logoSvg(id) }} />;
}
