export type Reaction = 'up' | 'down' | 'star'
export type Disclosure = 'undisclosed' | 'long' | 'short' | 'none'

export type Comment = {
  id: number
  username: string
  body: string
  created_at: string
  mine: boolean
  ups: number
  downs: number
  stars: number
  reaction: Reaction | null
  disclosure?: Disclosure
  parent_id?: number | null
  replies?: Comment[]
}

export type BlockedMember = {
  username: string
  created_at: string
}

export const disclosureOptions: readonly Disclosure[] = ['undisclosed', 'long', 'short', 'none']

export const disclosureLabels: Record<Disclosure, string> = {
  undisclosed: 'No disclosure',
  long: 'Long',
  short: 'Short',
  none: 'No position',
}

const topicPattern =
  /^(coin:[a-z0-9-]{1,80}|news:[a-f0-9]{64}|stock:[A-Z0-9.-]{1,16}|event:[0-9]{10}-[0-9]{2}-[0-9]{6})$/

export function validTopic(topic: string) {
  return topicPattern.test(topic)
}

export function stockTopic(symbol: string) {
  return `stock:${symbol.toUpperCase()}`
}

export function eventTopic(accessionId: string) {
  return `event:${accessionId}`
}

export function reactionCounts(row: Comment, next: Reaction | null) {
  const delta = (key: Reaction) => Number(next === key) - Number(row.reaction === key)
  return {
    reaction: next,
    ups: row.ups + delta('up'),
    downs: row.downs + delta('down'),
    stars: row.stars + delta('star'),
  }
}

export function updateReaction(
  rows: Comment[],
  commentId: number,
  next: Reaction | null,
): Comment[] {
  return rows.map((row) => {
    if (row.id === commentId) return { ...row, ...reactionCounts(row, next) }
    if (!row.replies?.length) return row
    return {
      ...row,
      replies: row.replies.map((reply) =>
        reply.id === commentId ? { ...reply, ...reactionCounts(reply, next) } : reply,
      ),
    }
  })
}

export function removeComment(rows: Comment[], commentId: number): Comment[] {
  return rows
    .filter((row) => row.id !== commentId)
    .map((row) =>
      row.replies?.length
        ? { ...row, replies: row.replies.filter((reply) => reply.id !== commentId) }
        : row,
    )
}

export function hideAuthor(rows: Comment[], username: string): Comment[] {
  return rows
    .filter((row) => row.username !== username)
    .map((row) =>
      row.replies?.length
        ? { ...row, replies: row.replies.filter((reply) => reply.username !== username) }
        : row,
    )
}
