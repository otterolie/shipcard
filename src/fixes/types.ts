export type FixCategory = "tag" | "image" | "url" | "duplicate";

export type Fix = {
  id: string;
  label: string;
  /** Score points recovered (0 = quality improvement without direct score weight). */
  weight: number;
  explain: string;
  snippet?: string;
  category: FixCategory;
};
