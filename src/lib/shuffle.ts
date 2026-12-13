export function shuffle<T>(
  items: T[],
  random: () => number = Math.random,
): T[] {
  for (let index = items.length - 1; index > 0; index -= 1) {
    const randomIndex = Math.min(
      index,
      Math.floor(Math.max(0, random()) * (index + 1)),
    )
    const current = items[index]
    const replacement = items[randomIndex]
    if (current === undefined || replacement === undefined) continue
    items[index] = replacement
    items[randomIndex] = current
  }
  return items
}
