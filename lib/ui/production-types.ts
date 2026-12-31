export type Size = { label: string; units: number };
export type Pack = Size & { count: number };
export type Market = { id: string; name: string; date: string; revision: number };
export type Choice = {
  id: string;
  name: string;
  revision: number;
  cardRevision: number;
  yield: string;
  reference: string;
  sizes: Size[];
};
