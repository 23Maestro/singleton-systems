import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { loadReel, loadSharedOrder, ORDER_HOST, reelMediaBase } from "@/lib/reel-order";
import ReelOrderPicker from "./ReelOrderPicker";

// Its own site: share previews and the canonical link point here, never at the editing site.
export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const reel = await loadReel(token);
  const title = reel ? `${reel.athlete} highlight order` : "Highlight order";
  const url = `https://${ORDER_HOST}/reel-order/${token}`;
  const description = "Drag the plays into the order you want, then send it.";
  const image = reel?.timeline[0] ? [{ url: `${reelMediaBase(token)}/${reel.timeline[0].id}.jpg`, alt: title }] : [];
  return {
    metadataBase: new URL(`https://${ORDER_HOST}`),
    title: { absolute: title },
    applicationName: "Highlight order",
    authors: [],
    creator: null,
    publisher: null,
    keywords: null,
    category: null,
    description,
    robots: { index: false, follow: false },
    referrer: "no-referrer",
    alternates: { canonical: url },
    openGraph: { title, description, url, type: "website", siteName: "Highlight order", images: image },
    twitter: { card: "summary_large_image", title, description, images: image },
  };
}

// Every visit reads the latest shared order.
export const dynamic = "force-dynamic";

export default async function ReelOrderPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const reel = await loadReel(token);
  if (!reel) notFound();
  return <ReelOrderPicker reel={reel} token={token} media={reelMediaBase(token)} saved={await loadSharedOrder(token)} />;
}
