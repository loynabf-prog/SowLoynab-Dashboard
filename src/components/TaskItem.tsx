import { Check } from 'lucide-react'
import { dateRelative } from '../lib/format'
import type { Task } from '../lib/types'
import { AssigneeChips } from './Assignee'
import { useCategories } from '../context/CategoryContext'
import { prioById } from '../lib/priority'

export interface TaskRow extends Task {
  clients?: { name: string } | null
  leads?: { name: string } | null
}

// Eine Aufgabe: Kreis zum Abhaken, Titel, darunter nur, was man wissen muss.
export default function TaskItem({ t, onToggle, onEdit, ohneDatum }: {
  t: TaskRow
  onToggle: () => void
  onEdit: () => void
  /** Steht schon in der Ueberschrift */
  ohneDatum?: boolean
}) {
  const { byId } = useCategories()
  const prio = prioById(t.priority)
  const due = t.due_date ? dateRelative(t.due_date) : null
  const meta = [t.due_time ? `${t.due_time.slice(0, 5)} Uhr` : null, t.clients?.name ?? t.leads?.name, byId(t.category)?.name].filter(Boolean).join(', ')
  return (
    <div className={`au-zeile ${t.done ? 'fertig' : ''}`}>
      <button className={`au-kreis ${(t.priority ?? 0) >= 2 ? 'wichtig' : ''}`} onClick={onToggle} aria-pressed={t.done} aria-label={t.done ? `${t.title} wieder öffnen` : `${t.title} abhaken`}>
        <i>{t.done && <Check strokeWidth={3} />}</i>
      </button>
      <button className="au-text" onClick={onEdit}>
        <strong>{t.title}</strong>
        {(meta || (due && (!ohneDatum || due.overdue)) || prio) && (
          <small>
            {due && (!ohneDatum || due.overdue) && !t.done && <b className={due.overdue ? 'rot' : ''}>{due.text}</b>}
            {meta && <span>{meta}</span>}
          </small>
        )}
      </button>
      <AssigneeChips ids={t.assignee_ids ?? []} />
    </div>
  )
}
