import Link from "next/link";

export default function Brand({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="brand" aria-label="Zazi Storefront home">
      <span className="brand-mark">z</span>
      <span>zazi<span className="brand-light"> storefront</span></span>
    </Link>
  );
}
