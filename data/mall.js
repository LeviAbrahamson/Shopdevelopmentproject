// Mall data for the walkthrough guide.
//
// SHOP NUMBERS AND LEVELS are real, collected in December 2026 from public
// listings (see SOURCES below). They are not verified on site and may be out
// of date. Where sources disagreed, the mall's own directory was preferred.
//
// POSITIONS ARE APPROXIMATE. The mall's floor plan isn't published in a form
// we could use, and a shop number is not a map coordinate. js/layout.js places
// each shop on its level, runs units in shop-number order around the
// concourse loop, puts the 300-series units (the 2011 south-east extension)
// in the south-east wing, and puts the anchor units (numbers like U0A, L0D)
// in the anchor spaces at either end.
//
// Level prefixes: B = banking & services level, L = Lower Level, U = Upper
// Level, C/F = cinema and food court. The vertical order of the B and C/F
// levels relative to L and U is assumed, not confirmed.
//
// Opening hours are not collected yet; the default below is a placeholder.

export const SOURCES = {
  sc: "Sandton City directory pages (sandtoncity.com / sandtoncity.co.za), via search results",
  gz: "Guzzle mall directory (guzzle.co.za/malls/890)",
  brand: "The retailer's own store locator",
  wl: "Wanderlog listing",
};

// Shop pages on the mall's own website (www.sandtoncity.com/shops/<slug>/).
// Only slugs seen in search results are listed; other shops link to the
// mall's home page instead of a guessed address.
export const MALL_SITE = "https://www.sandtoncity.com/";
export const SHOP_PAGES = {
  "Absa": "absa", "Standard Bank": "standard-bank", "Capitec": "capitec-bank", "Vodacom 4U": "vodacom-4u",
  "MTN": "mtn", "MTN Direct": "mtn-direct", "Checkers Hyper": "checkers-hyper", "Woolworths": "woolworths",
  "Clicks": "clicks", "Dis-Chem": "dischem", "Sportscene": "sportscene", "Cotton On": "cotton-on",
  "Exclusive Books": "exclusive-books", "Edgars": "edgars", "Montblanc": "montblanc", "Cartier": "cartier",
  "Tod's": "tods", "Louis Vuitton": "louis-vuitton", "Boss": "boss-hugo-boss", "Hugo Boss": "boss-hugo-boss",
  "Mugg & Bean": "mugg-bean", "Truworths": "truworths", "Zara": "zara", "Foschini": "foschini",
};
export const shopPage = (name) => SHOP_PAGES[name] ? `${MALL_SITE}shops/${SHOP_PAGES[name]}/` : null;

export const MALL = {
  name: "Sandton City",
  subtitle: "Unofficial walkthrough guide",
  defaultHours: "Check with the store",
  // 1 map unit = 0.25 m, walking speed ~1.2 m/s
  metresPerUnit: 0.25,
  walkSpeed: 1.2,
  categories: {
    fashion:  { label: "Fashion",         color: "#e8846b" },
    luxury:   { label: "Luxury",          color: "#d9b26a" },
    beauty:   { label: "Health & Beauty", color: "#e58fb3" },
    tech:     { label: "Tech",            color: "#6fb1e8" },
    food:     { label: "Food & Drink",    color: "#f0b44c" },
    grocery:  { label: "Grocery",         color: "#7cc68a" },
    home:     { label: "Home",            color: "#b49be0" },
    books:    { label: "Books & Gifts",   color: "#58c4bd" },
    sport:    { label: "Sport",           color: "#9fd060" },
    leisure:  { label: "Entertainment",   color: "#8f8cf0" },
    services: { label: "Banks & Services", color: "#9aa7b8" },
  },
  // Floors from bottom to top. Each shop: [name, category, description, shop number, source]
  floors: [
    {
      id: 0, short: "B", name: "B Level", prefix: "B",
      entrances: ["Parking access (position approx.)"],
      shops: [
        ["Absa", "services", "Bank branch and ATMs.", "B6", "sc"],
        ["Nedbank", "services", "Bank branch and ATMs.", "B10", "sc"],
        ["FNB", "services", "Bank branch and ATMs.", "B11", "sc"],
        ["Standard Bank", "services", "Bank branch and ATMs.", "B15", "sc"],
        ["Nike", "sport", "Footwear, apparel and equipment.", "B22", "sc"],
        ["Vodacom 4U", "tech", "Phones, contracts and accessories.", "B28A", "sc"],
        ["Nando's", "food", "Flame-grilled peri-peri chicken.", "B37", "sc"],
        ["iStore", "tech", "Apple products and accessories.", "BC37A", "brand"],
      ],
    },
    {
      id: 1, short: "L", name: "Lower Level", prefix: "L",
      entrances: ["Rivonia Road entrance (position approx.)", "Sandton Drive parking entrance (position approx.)"],
      shops: [
        ["Checkers Hyper", "grocery", "Hypermarket with groceries and household goods. MediRite pharmacy inside.", "L0A", "sc"],
        ["Woolworths", "grocery", "Food hall, clothing and homeware (lower level).", "L0D", "sc"],
        ["McDonald's", "food", "Burgers and fries.", "L2", "sc"],
        ["MTN Direct", "tech", "Phones and contracts, next to Checkers Hyper.", "L13", "sc"],
        ["Sportscene", "sport", "Streetwear and sneakers.", "L13A", "sc"],
        ["Capitec", "services", "Bank branch.", "L14E", "sc"],
        ["Typo", "books", "Gifts, stationery and accessories.", "L28", "sc"],
        ["PostNet", "services", "Courier, printing and copying.", "L38B", "brand"],
        ["Exclusive Books", "books", "Books, magazines and stationery.", "L50B", "sc"],
        ["MAC Cosmetics", "beauty", "Make-up and skincare.", "L51B", "gz"],
        ["Swarovski", "luxury", "Crystal jewellery and gifts.", "L58", "gz"],
        ["Diesel", "fashion", "Denim and fashion.", "L73A", "brand"],
        ["Clicks", "beauty", "Pharmacy, toiletries and health essentials.", "L79", "sc"],
        ["Nespresso", "food", "Coffee boutique.", "L301", "sc"],
        ["Mr Price", "fashion", "Affordable fashion.", "L303", "brand"],
        ["Cotton On", "fashion", "Casual wear and basics.", "L305", "sc"],
        ["Ackermans", "fashion", "Family clothing.", "L306", "wl"],
        ["Dis-Chem", "beauty", "Pharmacy, clinic and wellness.", "L320", "sc"],
        ["MTN", "tech", "Phones, data and contracts.", "L321", "sc"],
      ],
    },
    {
      id: 2, short: "U", name: "Upper Level", prefix: "U",
      entrances: ["Link to Nelson Mandela Square (position approx.)"],
      shops: [
        ["Edgars", "fashion", "Department store: fashion, beauty and homeware.", "U0A", "sc"],
        ["Woolworths", "fashion", "Clothing, beauty and home (upper level).", "U0D", "sc"],
        ["Montblanc", "luxury", "Writing instruments, watches and leather.", "U12A", "sc"],
        ["Cartier", "luxury", "Jewellery and watches. Diamond Walk.", "U13", "sc"],
        ["Gucci", "luxury", "Italian luxury fashion. Diamond Walk.", "U15", "brand"],
        ["Burberry", "luxury", "British heritage fashion. Diamond Walk.", "U16", "sc"],
        ["Prada", "luxury", "Luxury fashion and leather goods. Diamond Walk.", "U18", "gz"],
        ["Tod's", "luxury", "Italian shoes and leather goods. Diamond Walk.", "U23", "brand"],
        ["Dolce & Gabbana", "luxury", "Italian luxury fashion.", "U24", "brand"],
        ["Louis Vuitton", "luxury", "Leather goods, fashion and accessories. (The brand's own site says Shop 26.)", "U25", "sc"],
        ["Polo", "fashion", "Classic casual wear.", "U31", "brand"],
        ["Boss", "fashion", "Tailoring and menswear.", "U32", "sc"],
        ["Hugo Boss", "fashion", "Contemporary menswear.", "U33", "sc"],
        ["Mugg & Bean", "food", "Sit-down café. (One listing says temporarily closed.)", "U35", "sc"],
        ["BeautyOnTApp", "beauty", "Beauty products and treatments.", "U48", "brand"],
        ["Truworths", "fashion", "Fashion and footwear.", "U66", "sc"],
        ["Cape Union Mart", "sport", "Outdoor, travel and adventure gear.", "U85", "gz"],
        ["Zara", "fashion", "Trend-led fashion for women, men and kids.", "U302/303", "sc"],
        ["Foschini", "fashion", "Women's fashion and accessories.", "U304", "sc"],
        ["Sportsmans Warehouse", "sport", "Sports equipment and outdoor gear.", "U309", "brand"],
        ["adidas", "sport", "Brand centre. (Another listing says L326.)", "U317", "wl"],
        ["Pandora", "luxury", "Charms and jewellery.", "U324", "sc"],
      ],
    },
    {
      id: 3, short: "C/F", name: "Cinema & Food Level", prefix: "CF",
      entrances: [],
      shops: [
        ["Ster-Kinekor", "leisure", "Cinema complex.", "C0", "gz"],
        ["Ocean Basket", "food", "Seafood and sushi.", "F3", "sc"],
      ],
    },
  ],
};
