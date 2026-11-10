export interface BuildingApi { update(s: { sel?: number | null; hov?: number | null; cut?: boolean; styles?: ({ fill?: string; fa?: number; edge?: string; ea?: number })[] }): void; dispose(): void }
export function mountBuilding(el: HTMLElement, opts: { url: string; floors: [number, number][]; onHover?: (i: number | null) => void; onPick?: (i: number) => void }): Promise<BuildingApi>;
