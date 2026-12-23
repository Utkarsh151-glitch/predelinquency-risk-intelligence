/** Downloads the illustrative customers. Each file is fetched once and kept, for use with React's use(). */
import { detailFile, detailSchema, listSchema, PER_FILE, type IllustrativeDetail, type IllustrativeList } from "./illustrative";
import { load } from "./load";

const FOLDER = "/data/illustrative";
const files = new Map<string, Promise<unknown>>();

function once<T>(name: string, start: () => Promise<T>): Promise<T> {
  if (!files.has(name)) files.set(name, start());
  return files.get(name) as Promise<T>;
}

export const illustrativeList = (): Promise<IllustrativeList> =>
  once("list.json", () => load(`${FOLDER}/list.json`, listSchema));

const customersIn = (name: string) =>
  once(name, async () => (await load(`${FOLDER}/${name}`, detailSchema)).customers);

const details = new Map<number, Promise<IllustrativeDetail>>();
export function illustrativeDetail(index: number): Promise<IllustrativeDetail> {
  if (!details.has(index)) details.set(index, customersIn(detailFile(index)).then((customers) => customers[index % PER_FILE]!));
  return details.get(index)!;
}
