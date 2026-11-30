/** The data sets behind the tools, keyed as SourceLine's `used` prop expects. */
import { sources as all } from "./data";

export type ToolSource = keyof typeof all;
export type DataSource = { name: string; urls: string[]; note?: string; fetched: string };
export const sources: Record<ToolSource, DataSource> = all;
export const sourceKeys = Object.keys(all) as ToolSource[];
