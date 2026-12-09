import type { Metadata } from "next";
import WorldMap from "@/components/map/WorldMap";
import { getMapData } from "@/lib/geo";

export const metadata: Metadata = { title: "Map · Alecita PhD Tracker" };

export default function MapPage() {
  return <WorldMap data={getMapData()} />;
}
