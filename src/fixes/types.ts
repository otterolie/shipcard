export type FixCategory = "tag" | "image" | "url" | "duplicate";

export type Fix = {
  id: string;
  label: string;
  /** Score points recovered (0 = quality improvement without direct score weight). */
  weight: number;
  explain: string;
  /** Framework-specific instructions for creating the asset or applying the change. */
  how?: string;
  snippet?: string;
  category: FixCategory;
};
