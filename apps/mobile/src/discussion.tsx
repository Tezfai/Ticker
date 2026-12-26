import ArrowDown from 'lucide-react-native/icons/arrow-down'
import ArrowUp from 'lucide-react-native/icons/arrow-up'
import CornerDownRight from 'lucide-react-native/icons/corner-down-right'
import Sparkles from 'lucide-react-native/icons/sparkles'
import Star from 'lucide-react-native/icons/star'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, Pressable, Text, View } from 'react-native'
import {
  type CommunitySummaryResponse,
  type FactCheckResponse,
  runCommunitySummary,
  runFactCheck,
  topicContext,
} from './analyst'
import { CommunitySummaryCard, InlineClaimVerdict } from './analyst-ui'
import { apiOrigin } from './api'
import { client } from './client'
import {
  type Comment,
  type Disclosure,
  disclosureLabels,
  disclosureOptions,
  hideAuthor,
  type Reaction,
  removeComment,
  updateReaction,
} from './community'
import { trackUsage } from './metrics-ui'
import { Button, Field, Link, Notice, s, useColors } from './ui'

const buttons = [
  ['up', 'Upvote', 'ups', ArrowUp],
  ['down', 'Downvote', 'downs', ArrowDown],
  ['star', 'Star', 'stars', Star],
] as const

function DisclosureTag({ disclosure }: { disclosure?: Disclosure }) {
  const c = useColors()
  if (!disclosure || disclosure === 'undisclosed') return null
  const color = disclosure === 'long' ? c.gain : disclosure === 'short' ? c.loss : c.muted
  return (
    <View
      style={{
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: c.line,
        backgroundColor: c.panel,
      }}
    >
      <Text style={{ fontSize: 11, fontWeight: '600', color }}>{disclosureLabels[disclosure]}</Text>
    </View>
  )
}

export function Discussion({ topic, username }: { topic: string; username: string }) {
  const c = useColors()
  const [rows, setRows] = useState<Comment[]>([])
  const [draft, write] = useState('')
  const [disclosure, setDisclosure] = useState<Disclosure>('undisclosed')
  const [replyTo, setReplyTo] = useState<{ id: number; username: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [more, setMore] = useState(false)
  const [error, warn] = useState('')
  const [loading, setLoading] = useState(true)
  const [checks, setChecks] = useState<
    Record<number, { loading: boolean; result?: FactCheckResponse; error?: string }>
  >({})
  const [threadBrief, setThreadBrief] = useState<{
    open: boolean
    loading: boolean
    result?: CommunitySummaryResponse
    error?: string
  }>({ open: false, loading: false })
  const generation = useRef(0)
  const locked = useRef(false)

  async function summarizeThread() {
    if (threadBrief.loading || !rows.length) return
    const flattened = rows.flatMap((r) => [r, ...(r.replies ?? [])]).slice(0, 25)
    setThreadBrief({ open: true, loading: true })
    try {
      const result = await runCommunitySummary(apiOrigin(), {
        ...topicContext(topic),
        comments: flattened.map((r) => ({
          id: r.id,
          username: r.username,
          body: r.body,
          disclosure: r.disclosure,
          ups: r.ups,
          downs: r.downs,
        })),
      })
      trackUsage('communityBriefs')
      setThreadBrief({ open: true, loading: false, result })
    } catch {
      setThreadBrief({
        open: true,
        loading: false,
        error: 'Thread summary unavailable right now.',
      })
    }
  }

  async function verifyComment(row: Comment) {
    if (checks[row.id]?.loading) return
    setChecks((prev) => ({ ...prev, [row.id]: { loading: true } }))
    try {
      const result = await runFactCheck(apiOrigin(), {
        claim: row.body,
        ...topicContext(topic),
      })
      trackUsage('factChecks')
      setChecks((prev) => ({ ...prev, [row.id]: { loading: false, result } }))
    } catch {
      setChecks((prev) => ({
        ...prev,
        [row.id]: { loading: false, error: 'Fact-check unavailable right now.' },
      }))
    }
  }

  const load = useCallback(
    async (before?: number) => {
      const request = ++generation.current
      setLoading(true)
      warn('')
      try {
        const { data, error } = await client().rpc('ticker_thread', {
          p_topic: topic,
          p_before: before ?? null,
        })
        if (request !== generation.current) return
        if (error || !Array.isArray(data)) throw new Error()
        setRows((existing) => (before ? [...existing, ...data.slice(0, 20)] : data.slice(0, 20)))
        setMore(data.length > 20)
      } catch {
        if (request === generation.current) warn('Discussion unavailable. Refresh to try again.')
      } finally {
        if (request === generation.current) setLoading(false)
      }
    },
    [topic],
  )

  useEffect(() => {
    void load()
    return () => {
      generation.current++
    }
  }, [load])

  async function act(
    action: Reaction | 'delete' | 'report' | 'block' | 'clear' | 'post',
    comment?: Comment,
  ) {
    if (locked.current || loading) return
    locked.current = true
    setBusy(true)
    warn('')
    try {
      const args: Record<string, unknown> = {
        p_topic: topic,
        p_action: action,
        p_body: action === 'post' ? draft.trim() : null,
        p_comment: comment?.id ?? null,
      }
      if (action === 'post' && (replyTo || disclosure !== 'undisclosed')) {
        args.p_parent = replyTo?.id ?? null
        args.p_disclosure = disclosure
      }
      const { error } = await client().rpc('ticker_action', args)
      if (error) {
        if (error.code === 'PT429') {
          warn('Wait five seconds between posts.')
        } else if (error.code === 'PGRST202' || error.code === '23514' || error.code === '42501') {
          warn(
            'This action requires applying the latest community database migration on your Supabase project.',
          )
        } else {
          warn('Couldn’t save. Refresh before trying again.')
        }
        return
      }
      if (action === 'post') {
        write('')
        setReplyTo(null)
        setDisclosure('undisclosed')
        await load()
      } else if (comment) {
        if (action === 'block') {
          setRows((list) => hideAuthor(list, comment.username))
        } else if (action === 'delete' || action === 'report') {
          setRows((list) => removeComment(list, comment.id))
        } else {
          setRows((list) => updateReaction(list, comment.id, action === 'clear' ? null : action))
        }
      }
    } catch {
      warn('Connection interrupted. Refresh before trying again.')
    } finally {
      locked.current = false
      setBusy(false)
    }
  }

  function confirmModeration(row: Comment, kind: 'delete' | 'report' | 'block') {
    if (kind === 'block') {
      Alert.alert(
        `Block @${row.username}?`,
        'Their comments will be hidden for you across all discussions. You can unblock them anytime in Profile.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Block', style: 'destructive', onPress: () => void act('block', row) },
        ],
      )
      return
    }
    Alert.alert(
      kind === 'delete' ? 'Delete your comment?' : 'Report and hide this comment?',
      kind === 'delete'
        ? 'This removes it for everyone.'
        : 'The comment will be hidden for you and flagged for review.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: kind === 'delete' ? 'Delete' : 'Report',
          style: 'destructive',
          onPress: () => void act(kind, row),
        },
      ],
    )
  }

  function renderComment(row: Comment, nested = false) {
    return (
      <View
        key={row.id}
        style={
          nested
            ? {
                marginLeft: 16,
                paddingLeft: 12,
                paddingTop: 10,
                borderLeftWidth: 2,
                borderColor: c.line,
                gap: 6,
              }
            : { borderTopColor: c.line, borderTopWidth: 1, paddingTop: 16, gap: 8 }
        }
      >
        <View style={[s.row, { flexWrap: 'wrap', gap: 6 }]}>
          <Text style={[s.label, { color: c.ink }]}>
            @{row.username}
            {row.mine ? ' · You' : ''}
          </Text>
          <DisclosureTag disclosure={row.disclosure} />
          <Text style={[s.small, { color: c.muted }]}>
            {new Date(row.created_at).toLocaleString(undefined, {
              month: 'short',
              day: 'numeric',
              hour: 'numeric',
              minute: '2-digit',
            })}
          </Text>
        </View>
        <Text selectable style={[s.body, { color: c.ink }]}>
          {row.body}
        </Text>
        <View style={[s.row, { gap: 4, flexWrap: 'wrap' }]}>
          {buttons.map(([key, label, count, Icon]) => {
            const selected = row.reaction === key
            const color = selected ? (key === 'down' ? c.danger : c.accent) : c.muted
            return (
              <Pressable
                key={key}
                accessibilityRole="button"
                accessibilityLabel={`${label}, ${row[count]}`}
                accessibilityState={{ selected }}
                disabled={busy || loading}
                onPress={() => void act(selected ? 'clear' : key, row)}
                style={[
                  s.row,
                  {
                    gap: 5,
                    minWidth: 48,
                    minHeight: 40,
                    paddingHorizontal: 7,
                    backgroundColor: selected ? c.panel : 'transparent',
                    borderRadius: 10,
                  },
                ]}
              >
                <Icon size={17} color={color} />
                <Text style={[s.small, { color }]}>{row[count]}</Text>
              </Pressable>
            )
          })}
          {!nested ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Reply to ${row.username}`}
              disabled={busy || loading}
              onPress={() => setReplyTo({ id: row.id, username: row.username })}
              style={[s.row, { gap: 4, minHeight: 40, paddingHorizontal: 8 }]}
            >
              <CornerDownRight size={15} color={c.muted} />
              <Text style={[s.small, { color: c.muted, fontWeight: '600' }]}>Reply</Text>
            </Pressable>
          ) : null}
          <View style={[s.row, { marginLeft: 'auto', gap: 12 }]}>
            <Link
              disabled={busy || loading || Boolean(checks[row.id]?.loading)}
              label={checks[row.id]?.result ? 'Recheck' : 'Check claim'}
              onPress={() => void verifyComment(row)}
            />
            {row.mine ? (
              <Link
                disabled={busy || loading}
                label="Delete"
                onPress={() => confirmModeration(row, 'delete')}
              />
            ) : (
              <>
                <Link
                  disabled={busy || loading}
                  label="Report"
                  onPress={() => confirmModeration(row, 'report')}
                />
                <Link
                  disabled={busy || loading}
                  label="Block"
                  onPress={() => confirmModeration(row, 'block')}
                />
              </>
            )}
          </View>
        </View>
        {checks[row.id] ? (
          <InlineClaimVerdict
            loading={checks[row.id].loading}
            result={checks[row.id].result}
            error={checks[row.id].error}
          />
        ) : null}
        {!nested && row.replies?.length ? (
          <View style={{ gap: 6, marginTop: 4 }}>
            {row.replies.map((reply) => renderComment(reply, true))}
          </View>
        ) : null}
      </View>
    )
  }

  return (
    <View style={{ gap: 14 }}>
      <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }]}>
        <Text accessibilityRole="header" style={{ color: c.ink, fontSize: 21, fontWeight: '600' }}>
          Discussion
        </Text>
        <View style={[s.row, { gap: 12 }]}>
          {rows.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              disabled={threadBrief.loading || loading}
              onPress={() => void summarizeThread()}
              style={[s.row, { gap: 5, minHeight: 36 }]}
            >
              <Sparkles size={15} color={c.accent} />
              <Text style={{ fontSize: 14, fontWeight: '600', color: c.accent }}>
                {threadBrief.result ? 'Refresh brief' : 'AI Brief'}
              </Text>
            </Pressable>
          ) : null}
          <Link label="Refresh" onPress={() => void load()} disabled={busy || loading} />
        </View>
      </View>
      {threadBrief.open ? (
        <CommunitySummaryCard
          summary={threadBrief.result}
          loading={threadBrief.loading}
          error={threadBrief.error}
          onClose={() => setThreadBrief((prev) => ({ ...prev, open: false }))}
        />
      ) : null}
      {replyTo ? (
        <View
          style={[
            s.row,
            {
              justifyContent: 'space-between',
              paddingHorizontal: 12,
              paddingVertical: 8,
              borderRadius: 10,
              backgroundColor: c.panel,
              borderWidth: 1,
              borderColor: c.line,
            },
          ]}
        >
          <Text style={[s.small, { color: c.ink }]}>Replying to @{replyTo.username}</Text>
          <Link label="Cancel" onPress={() => setReplyTo(null)} />
        </View>
      ) : null}
      <Field
        label={`Public to members as @${username}`}
        value={draft}
        editable={!busy}
        multiline
        maxLength={800}
        onChangeText={write}
        placeholder={
          replyTo ? `Reply to @${replyTo.username}` : 'Share evidence, a thought, or a question'
        }
      />
      <View style={{ gap: 6 }}>
        <Text style={[s.small, { color: c.muted }]}>Position disclosure (optional)</Text>
        <View style={[s.row, { flexWrap: 'wrap', gap: 6 }]}>
          {disclosureOptions.map((option) => {
            const active = option === disclosure
            const tone =
              option === 'long' ? c.gain : option === 'short' ? c.loss : active ? c.ink : c.muted
            return (
              <Pressable
                key={option}
                accessibilityRole="radio"
                accessibilityState={{ checked: active }}
                disabled={busy}
                onPress={() => setDisclosure(option)}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 7,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: active ? c.accent : c.line,
                  backgroundColor: active ? c.panel : 'transparent',
                }}
              >
                <Text style={{ fontSize: 12.5, fontWeight: '600', color: active ? tone : c.muted }}>
                  {disclosureLabels[option]}
                </Text>
              </Pressable>
            )
          })}
        </View>
      </View>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Text style={[s.small, { color: c.muted }]}>{draft.length} / 800</Text>
        <Pressable
          accessibilityRole="button"
          disabled={!draft.trim() || busy || loading}
          onPress={() => void act('post')}
          style={{
            minHeight: 44,
            backgroundColor: c.button,
            opacity: !draft.trim() || busy || loading ? 0.5 : 1,
            borderRadius: 12,
            paddingHorizontal: 18,
            justifyContent: 'center',
          }}
        >
          <Text style={[s.label, { color: c.onButton }]}>
            {replyTo ? 'Post reply' : 'Post comment'}
          </Text>
        </Pressable>
      </View>
      {error ? <Notice message={error} /> : null}
      {!loading && !error && !rows.length ? (
        <Text style={[s.body, { color: c.muted }]}>No comments yet. Start the conversation.</Text>
      ) : null}
      {rows.map((row) => renderComment(row))}
      {loading ? (
        <ActivityIndicator color={c.accent} />
      ) : more ? (
        <Button
          label="Older comments"
          secondary
          disabled={busy}
          onPress={() => void load(rows.at(-1)?.id)}
        />
      ) : null}
    </View>
  )
}
