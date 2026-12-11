declare const __CARD_BUILD__: string;

type CardText = { graph?: any[] };

/** The address of the picture a blog post's card shows: the article's first (16:9) cover image. */
export const cardPicture = (seo: CardText): string | undefined => {
  const image = seo.graph?.find((n) => n?.["@type"] === "BlogPosting")?.image;
  const first = Array.isArray(image) ? image[0] : image;
  // The article lists ImageObjects; the card loads the address.
  return typeof first === "string" ? first : typeof first?.url === "string" ? first.url : undefined;
};

/**
 * Every build draws new cards and gives them new addresses, so no one keeps an old one.
 * The address comes from the build, not the page's text: a page rendered after an edit
 * must not point a new address at a card that has not been redrawn yet.
 */
export const getOpenGraphImagePath = (pathname: string) => {
  const route = pathname.split(/[?#]/, 1)[0].replace(/^\/+|\/+$/g, "");
  return `/open-graph/${route || "home"}.png?v=${__CARD_BUILD__}`;
};
