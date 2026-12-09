export type University = {
  id: string;
  name: string;
  city: string;
  /** Must match an `iso3` in data/countries.ts. */
  countryIso3: string;
  lat: number;
  lng: number;
  /** Path under /public. */
  logo: string;
};

// Placeholder data: three fake universities until real ones are added.
export const UNIVERSITIES: University[] = [
  {
    id: "a",
    name: "University A",
    city: "Boston, MA",
    countryIso3: "USA",
    lat: 42.3601,
    lng: -71.0589,
    logo: "/logos/a.svg",
  },
  {
    id: "b",
    name: "University B",
    city: "Chicago, IL",
    countryIso3: "USA",
    lat: 41.8781,
    lng: -87.6298,
    logo: "/logos/b.svg",
  },
  {
    id: "c",
    name: "University C",
    city: "San Francisco, CA",
    countryIso3: "USA",
    lat: 37.7749,
    lng: -122.4194,
    logo: "/logos/c.svg",
  },
];
