import {
  BookOpen, Briefcase, Camera, Code, Coffee, Dumbbell, Flag, Folder, Gamepad2, Globe, GraduationCap, Heart, House, Leaf,
  Lightbulb, Music, Palette, Plane, Rocket, ShoppingCart, Star, Target, Wallet, Wrench, type LucideIcon,
} from 'lucide-react'

/** Curated project icons, stored on the project by lucide name (kebab-case). No emoji anywhere. */
export const PROJECT_ICONS: { name: string; Icon: LucideIcon }[] = [
  { name: 'folder', Icon: Folder },
  { name: 'briefcase', Icon: Briefcase },
  { name: 'code', Icon: Code },
  { name: 'book-open', Icon: BookOpen },
  { name: 'graduation-cap', Icon: GraduationCap },
  { name: 'house', Icon: House },
  { name: 'heart', Icon: Heart },
  { name: 'dumbbell', Icon: Dumbbell },
  { name: 'shopping-cart', Icon: ShoppingCart },
  { name: 'plane', Icon: Plane },
  { name: 'music', Icon: Music },
  { name: 'camera', Icon: Camera },
  { name: 'palette', Icon: Palette },
  { name: 'rocket', Icon: Rocket },
  { name: 'star', Icon: Star },
  { name: 'flag', Icon: Flag },
  { name: 'target', Icon: Target },
  { name: 'lightbulb', Icon: Lightbulb },
  { name: 'wrench', Icon: Wrench },
  { name: 'globe', Icon: Globe },
  { name: 'coffee', Icon: Coffee },
  { name: 'leaf', Icon: Leaf },
  { name: 'gamepad-2', Icon: Gamepad2 },
  { name: 'wallet', Icon: Wallet },
]

export const DEFAULT_PROJECT_ICON = 'folder'

const byName = new Map(PROJECT_ICONS.map((i) => [i.name, i.Icon]))

/** The lucide component for a stored icon name; unknown names fall back to Folder. */
export function projectIcon(name: string): LucideIcon {
  return byName.get(name) ?? Folder
}
