import { useState } from 'react'
import { ArrowUpRight, Search } from 'lucide-react'
import { Modal } from './ui.tsx'
import { models, type Limits } from './engine.ts'
import { type GuideEntry } from './promptGuide.ts'

export function PromptGuide({
  model,
  limits,
  entries,
  hasText,
  close,
  choose,
  append,
}: {
  model: 'glide' | 'ultra'
  limits: Limits
  entries: GuideEntry[]
  hasText: boolean
  close: () => void
  choose: (example: string) => void
  append: (phrase: string) => void
}) {
  const [query, search] = useState('')
  const [topic, select] = useState('All')
  const topics = ['All', ...new Set(entries.map((e) => e.topic))]
  const searchable = (text: string) =>
    text
      .toLowerCase()
      .replace(/[−–—]/g, '-')
      .replace(/([+-])/g, ' $1 ')
      .replace(/×/g, 'x')
  const terms = searchable(query).trim().split(/\s+/)
  const matches = entries.filter(
    (e) =>
      (topic === 'All' || e.topic === topic) &&
      terms.every((t) =>
        searchable([e.prompt, e.meaning, e.aliases, e.topic].join(' ')).includes(t),
      ),
  )
  return (
    <Modal title="What can I type?" close={close}>
      <section className="prompt-guide">
        <div className="apart guide-model">
          <strong>{models[model]}</strong>
          <small>
            Speed limit {limits.speed}%
            {model === 'ultra' && ' · Travel ' + limits.low + '–' + limits.high + '%'} ·{' '}
            {limits.minutes} min limit
          </small>
        </div>
        <p>
          Pick one pattern. Add a pace, modifiers or a finisher in your own words. Numeric speeds
          take priority.{' '}
          {model === 'glide'
            ? 'A pace or pattern alone keeps both valves closed.'
            : 'Travel and speed are separate settings.'}
        </p>
        <label className="guide-search">
          <Search size={16} />
          <input
            type="search"
            aria-label="Search prompt guide"
            value={query}
            placeholder={
              model === 'glide'
                ? 'Search speed, suction, pulse counts…'
                : 'Search speed, travel, timed holds…'
            }
            onChange={(e) => {
              search(e.target.value)
              select('All')
            }}
          />
        </label>
        <div className="row wrap guide-topics">
          {topics.map((t) => (
            <button
              key={t}
              aria-pressed={topic === t}
              onClick={() => {
                select(t)
                search('')
              }}
            >
              {t}
            </button>
          ))}
        </div>
        <div className="guide-entries" key={topic + query}>
          {topics.slice(1).map((t) => {
            const list = matches.filter((e) => e.topic === t)
            if (!list.length) return null
            return (
              <section key={t}>
                <h3>{t}</h3>
                {list.map((entry) => (
                  <div className="guide-entry" key={entry.prompt}>
                    <div>
                      <strong>{entry.prompt}</strong>
                      <p>{entry.meaning}</p>
                      {entry.aliases &&
                        (entry.aliases.split(', ').length > 6 && !query.trim() ? (
                          <details>
                            <summary>
                              {entry.aliases.split(', ').length} other ways to say it
                            </summary>
                            <small>{entry.aliases}</small>
                          </details>
                        ) : (
                          <small>Also recognizes {entry.aliases}</small>
                        ))}
                    </div>
                    {hasText &&
                    ['Pace', 'Patterns', 'Modifiers', 'Ending'].includes(entry.topic) ? (
                      <button className="textbtn" onClick={() => append(entry.prompt)}>
                        Add phrase <ArrowUpRight size={15} />
                      </button>
                    ) : (
                      <button className="textbtn" onClick={() => choose(entry.prompt)}>
                        {hasText ? 'Replace text' : 'Use example'} <ArrowUpRight size={15} />
                      </button>
                    )}
                  </div>
                ))}
              </section>
            )
          })}
          {!matches.length && (
            <div className="guide-empty">
              No matching phrases.{' '}
              <button
                className="textbtn"
                onClick={() => {
                  search('')
                  select('All')
                }}
              >
                Show all
              </button>
            </div>
          )}
        </div>
        <small>
          Quick Prompt uses local rules and doesn’t learn from sessions. Select Generate to review
          the draft.
        </small>
      </section>
    </Modal>
  )
}
