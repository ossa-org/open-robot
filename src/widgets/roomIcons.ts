import { Armchair, Baby, Bath, BedDouble, CookingPot, DoorOpen, Monitor, Shirt, Utensils, type LucideIcon } from "lucide-react";

/** The pictures a person can choose for a room. The same names are in `crates/plugin/src/thing.rs`. */
const ICONS: Record<string, LucideIcon> = {
  kitchen: CookingPot,
  living: Armchair,
  bedroom: BedDouble,
  bathroom: Bath,
  dining: Utensils,
  office: Monitor,
  children: Baby,
  laundry: Shirt,
  other: DoorOpen,
};

const NAMES: [string, RegExp][] = [
  ["dining", /dining|jadaln|esszimmer|comedor|salle à manger|pranzo|eetkamer|jantar|столов|ダイニング|餐/i],
  ["kitchen", /kitchen|kuchni|küche|cocina|cuisine|cucina|keuken|cozinha|кухн|キッチン|台所|厨/i],
  ["children", /child|kid|nurser|dzieci|kinder|niñ|enfant|bambin|criança|детск|子供|儿童/i],
  ["bedroom", /bed|sypialni|schlaf|dormitorio|chambre|camera|slaap|quarto|спальн|寝室|卧/i],
  ["bathroom", /bath|toilet|wc|łazien|toalet|badez|^bad$|baño|salle de bain|bagno|badkamer|banheiro|ванн|туалет|浴|トイレ|卫生/i],
  ["living", /living|lounge|salon|salón|wohn|soggiorno|woonkamer|sala|гостин|リビング|居間|客厅/i],
  ["office", /office|study|biuro|gabinet|büro|arbeits|oficina|despacho|bureau|studio|kantoor|escritório|кабинет|書斎|书房/i],
  ["laundry", /laundry|praln|wasch|lavander|buanderie|wasruimte|прачечн|洗濯|洗衣/i],
];

/** The picture for a room: the chosen one, or the one its name suggests. */
export function roomIcon(chosen: unknown, name: string): LucideIcon {
  const suggested = () => NAMES.find(([, pattern]) => pattern.test(name))?.[0] ?? "other";
  return ICONS[typeof chosen === "string" && Object.hasOwn(ICONS, chosen) ? chosen : suggested()];
}
