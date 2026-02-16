import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import './App.css';

type ID = string;

export const PRIORITY = {
  Low: "low",
  Medium: "medium",
  High: "high",
} as const;
export type Priority = typeof PRIORITY[keyof typeof PRIORITY];

type Label = { id: ID; name: string };

type Task = {
  id: ID;
  title: string;
  description?: string;
  labels: Label[];
  priority: Priority;
  createdAt: number;
  dueAt?: number;
};

type Column = { id: ID; title: string; taskIds: ID[] };

type BoardState = {
  columns: Column[];
  tasks: Record<ID, Task>;
  darkMode: boolean;
};

const uid = (prefix = "id") => `${prefix}_${Date.now()}_${Math.floor(Math.random() * 10000)}`;

const LS_KEY = "kanban_real_look_v1";
const TODO_ID = "col_todo";
const DOING_ID = "col_doing";
const DONE_ID = "col_done";

const defaultBoard = (): BoardState => {
  const now = Date.now();
  const t1: Task = {
    id: uid("t"),
    title: "Write project spec",
    description: "Prepare requirements and acceptance criteria.",
    labels: [{ id: uid("l"), name: "spec" }],
    priority: PRIORITY.Medium,
    createdAt: now - 1000 * 60 * 60 * 24 * 40,
    dueAt: now - 1000 * 60 * 60 * 24 * 10,
  };
  const t2: Task = {
    id: uid("t"),
    title: "Design landing page",
    description: "Make hero and CTA sections.",
    labels: [{ id: uid("l"), name: "design" }],
    priority: PRIORITY.High,
    createdAt: now - 1000 * 60 * 60 * 24 * 8,
    dueAt: now + 1000 * 60 * 60 * 24 * 3,
  };
  const t3: Task = {
    id: uid("t"),
    title: "Setup CI",
    description: "Configure tests and deploy pipeline.",
    labels: [{ id: uid("l"), name: "devops" }],
    priority: PRIORITY.Low,
    createdAt: now - 1000 * 60 * 60 * 24 * 2,
    dueAt: now + 1000 * 60 * 60 * 24 * 12,
  };

  return {
    columns: [
      { id: TODO_ID, title: "To Do", taskIds: [t1.id, t3.id] },
      { id: DOING_ID, title: "Doing", taskIds: [t2.id] },
      { id: DONE_ID, title: "Done", taskIds: [] },
    ],
    tasks: { [t1.id]: t1, [t2.id]: t2, [t3.id]: t3 },
    darkMode: false,
  };
};

/* ------------------ Confirm context / modal ------------------ */

type ShowConfirmFn = (message: string) => Promise<boolean>;
const ConfirmContext = createContext<ShowConfirmFn | null>(null);

export function useConfirm() {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error("useConfirm must be used inside ConfirmProvider");
  return ctx;
}

function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<{ open: boolean; message: string; resolve?: (r: boolean) => void } | null>(null);

  const showConfirm: ShowConfirmFn = (message) =>
    new Promise((resolve) => {
      setState({ open: true, message, resolve });
    });

  const handleClose = (val: boolean) => {
    if (state?.resolve) state.resolve(val);
    setState(null);
  };

  return (
    <ConfirmContext.Provider value={showConfirm}>
      {children}
      {state?.open && (
        <div className="confirm-root" role="dialog" aria-modal="true">
          <div className="confirm-card">
            <div className="confirm-message">{state.message}</div>
            <div className="confirm-actions">
              <button onClick={() => handleClose(false)} className="btn btn-outline">Cancel</button>
              <button onClick={() => handleClose(true)} className="btn btn-danger">Delete</button>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}

/* ------------------ Small UI parts ------------------ */
function LabelBadge({ name }: { name: string }) {
  return <span className="label-badge">{name}</span>;
}

function CardSkeleton() {
  return (
    <div className="card card-skeleton">
      <div className="s-line s-line-lg" />
      <div className="s-line" />
      <div className="s-line s-line-sm" />
    </div>
  );
}

/* ------------------ AppInner (all logic lives here) ------------------ */
function AppInner() {
  const [board, setBoard] = useState<BoardState>(() => {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as BoardState;
        const cols = [
          parsed.columns?.find((c) => c.id === TODO_ID) ?? { id: TODO_ID, title: "To Do", taskIds: [] },
          parsed.columns?.find((c) => c.id === DOING_ID) ?? { id: DOING_ID, title: "In Progress", taskIds: [] },
          parsed.columns?.find((c) => c.id === DONE_ID) ?? { id: DONE_ID, title: "Done", taskIds: [] },
        ];
        const tasks = parsed.tasks ?? {};
        cols.forEach((c) => (c.taskIds = (c.taskIds || []).filter((tid) => tid in tasks)));
        const assigned = new Set(cols.flatMap((c) => c.taskIds));
        Object.keys(tasks).forEach((tid) => {
          if (!assigned.has(tid)) cols[0].taskIds.unshift(tid);
        });
        return { ...parsed, columns: cols, tasks, darkMode: parsed.darkMode ?? false };
      }
    } catch (e) {
      // ignore
    }
    return defaultBoard();
  });

  // search & filters
  const [query, setQuery] = useState("");
  const [selectedLabel, setSelectedLabel] = useState<string | "">("");
  const [selectedPriority, setSelectedPriority] = useState<Priority | "all">("all");

  // sort controls
  const [sortBy, setSortBy] = useState<"priority" | "due" | "created" | "none">("none");
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc");

  const comparePriority = (a: Task, b: Task) => {
    const rank = (p: Priority) => (p === PRIORITY.High ? 3 : p === PRIORITY.Medium ? 2 : 1);
    return rank(a.priority) - rank(b.priority);
  };

  const sortTasks = (arr: Task[]) => {
    const copy = arr.slice();
    if (sortBy === "none") return copy;
    copy.sort((a, b) => {
      let v = 0;
      if (sortBy === "priority") {
        v = comparePriority(a, b);
      } else if (sortBy === "due") {
        const da = a.dueAt ?? Number.MAX_SAFE_INTEGER;
        const db = b.dueAt ?? Number.MAX_SAFE_INTEGER;
        v = da === db ? 0 : da < db ? -1 : 1;
      } else if (sortBy === "created") {
        v = a.createdAt === b.createdAt ? 0 : a.createdAt < b.createdAt ? -1 : 1;
      }
      return sortOrder === "asc" ? v : -v;
    });
    return copy;
  };

  // task modal (create / edit)
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<ID | null>(null);
  const [formTitle, setFormTitle] = useState("");
  const [formDesc, setFormDesc] = useState("");
  const [formLabels, setFormLabels] = useState("");
  const [formPriority, setFormPriority] = useState<Priority>(PRIORITY.Medium);
  const [formColumnId, setFormColumnId] = useState<ID>(TODO_ID);
  const [formDueDate, setFormDueDate] = useState<string>("");
  const [saving, setSaving] = useState(false);

  // NEW: pendingCreateId ensures idempotent create
  const [pendingCreateId, setPendingCreateId] = useState<ID | null>(null);

  // persist
  useEffect(() => {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(board));
    } catch (e) { }
  }, [board]);

  // derive labels & counts
  const allLabels = useMemo(() => {
    const map = new Map<string, number>();
    Object.values(board.tasks).forEach((t) => t.labels.forEach((l) => map.set(l.name, (map.get(l.name) || 0) + 1)));
    return Array.from(map.entries()).map(([name, count]) => ({ name, count }));
  }, [board.tasks]);

  const counts = useMemo(() => {
    const byId = Object.fromEntries(board.columns.map((c) => [c.id, c.taskIds.length] as const));
    return { todo: byId[TODO_ID] || 0, doing: byId[DOING_ID] || 0, done: byId[DONE_ID] || 0 };
  }, [board.columns]);

  // past due = tasks with dueAt < now
  const pastDueCount = useMemo(() => {
    const now = Date.now();
    return Object.values(board.tasks).filter((t) => t.dueAt && t.dueAt < now).length;
  }, [board.tasks]);

  // open create
  const openCreate = (columnId: ID) => {
    setEditingTaskId(null);
    setFormTitle("");
    setFormDesc("");
    setFormLabels("");
    setFormPriority(PRIORITY.Medium);
    setFormColumnId(columnId);
    setFormDueDate("");
    setSaving(false);
    // generate a pending id for this create session
    setPendingCreateId(uid("t"));
    setTaskModalOpen(true);
  };

  // open edit
  const openEdit = (taskId: ID) => {
    const t = board.tasks[taskId];
    if (!t) return;
    setEditingTaskId(taskId);
    setFormTitle(t.title);
    setFormDesc(t.description ?? "");
    setFormLabels(t.labels.map((l) => l.name).join(", "));
    setFormPriority(t.priority);
    setFormColumnId(findTaskColumn(taskId) ?? TODO_ID);
    setFormDueDate(t.dueAt ? new Date(t.dueAt).toISOString().slice(0, 10) : "");
    setSaving(false);
    // clear pending create id because we're editing
    setPendingCreateId(null);
    setTaskModalOpen(true);
  };

  const findTaskColumn = (taskId: ID) => board.columns.find((c) => c.taskIds.includes(taskId))?.id ?? null;

  // save form (user-provided improved implementation)
  const saveTaskFromForm = () => {
    if (saving) return; // guard
    if (!formTitle.trim()) return alert("عنوان لازم است");

    setSaving(true);

    const labelNames = formLabels.split(",").map((s) => s.trim()).filter(Boolean);
    const labels: Label[] = labelNames.map((n) => ({ id: uid("l"), name: n }));

    const dueAtNumber = formDueDate ? new Date(formDueDate).setHours(23, 59, 59, 999) : undefined;

    // ----------------- EDIT EXISTING TASK -----------------
    if (editingTaskId) {
      setBoard((b) => {
        const t = b.tasks[editingTaskId];
        if (!t) return b;
        const newTask: Task = { ...t, title: formTitle, description: formDesc, labels, priority: formPriority, dueAt: dueAtNumber };
        const tasks = { ...b.tasks, [editingTaskId]: newTask };

        // immutable column move
        const cols = b.columns.map((c) => {
          if (c.taskIds.includes(editingTaskId) && c.id !== formColumnId) {
            return { ...c, taskIds: c.taskIds.filter((id) => id !== editingTaskId) };
          }
          if (c.id === formColumnId && !c.taskIds.includes(editingTaskId)) {
            return { ...c, taskIds: [editingTaskId, ...c.taskIds] };
          }
          return c;
        });

        return { ...b, tasks, columns: cols };
      });

      setSaving(false);
      setTaskModalOpen(false);
      return;
    }

    // ----------------- CREATE NEW TASK -----------------
    const id = uid("t");
    const newTask: Task = { id, title: formTitle, description: formDesc, labels, priority: formPriority, createdAt: Date.now(), dueAt: dueAtNumber };

    setBoard((b) => {
      // prevent duplicates (title + near-createdAt)
      const existing = Object.values(b.tasks).find((tt) => tt.title === newTask.title && Math.abs(tt.createdAt - newTask.createdAt) < 2000);
      if (existing) {
        return b;
      }

      const tasks = { ...b.tasks, [id]: newTask };

      // immutable add to column
      const cols = b.columns.map((c) => {
        if (c.id === (formColumnId || b.columns[0].id)) {
          return { ...c, taskIds: [id, ...c.taskIds] };
        }
        return c;
      });

      return { ...b, tasks, columns: cols };
    });

    setSaving(false);
    setTaskModalOpen(false);
  };

  /* use custom confirm modal - CALL INSIDE ConfirmProvider */
  const showConfirm = useConfirm();

  const deleteTask = async (taskId: ID) => {
    const ok = await showConfirm("Are you sure you want to delete this item?");
    if (!ok) return;
    setBoard((b) => {
      const tasks = { ...b.tasks };
      delete tasks[taskId];
      const cols = b.columns.map((c) => ({ ...c, taskIds: c.taskIds.filter((id) => id !== taskId) }));
      return { ...b, tasks, columns: cols };
    });
  };
  // helper: چرخش بین حالت‌های مختلف سورت
  const toggleSortCriteria = () => {
    setSortBy((current) => {
      if (current === "none") return "due";
      if (current === "due") return "created";
      if (current === "created") return "priority";
      return "none";
    });
  };

  // یک هلپر برای نمایش متن دکمه
  const getSortLabel = () => {
    switch (sortBy) {
      case "priority": return "Priority";
      case "due": return "Due Date";
      case "created": return "Created";
      default: return "None";
    }
  };

  // drag & drop (simple)
  const onDragStart = (e: React.DragEvent, taskId: ID, fromId: ID) => {
    e.dataTransfer.setData("text/plain", JSON.stringify({ taskId, fromId }));
    e.dataTransfer.effectAllowed = "move";
  };
  const onDragOver = (e: React.DragEvent) => e.preventDefault();
  const onDrop = (e: React.DragEvent, toId: ID) => {
    e.preventDefault();
    try {
      const raw = e.dataTransfer.getData("text/plain");
      const { taskId, fromId } = JSON.parse(raw);
      if (!taskId) return;
      setBoard((b) => {
        const cols = b.columns.map((c) => ({ ...c, taskIds: [...c.taskIds] }));
        const from = cols.find((c) => c.id === fromId);
        const to = cols.find((c) => c.id === toId);
        if (!from || !to) return b;
        from.taskIds = from.taskIds.filter((id) => id !== taskId);
        to.taskIds = [taskId, ...to.taskIds];
        return { ...b, columns: cols };
      });
    } catch (err) {
      // ignore
    }
  };

  // filtered + sorted list helper
  const matches = (t: Task) => {
    if (query && !(`${t.title} ${t.description ?? ""}`.toLowerCase().includes(query.toLowerCase()))) return false;
    if (selectedLabel && selectedLabel !== "" && !t.labels.some((l) => l.name === selectedLabel)) return false;
    if (selectedPriority !== "all" && t.priority !== selectedPriority) return false;
    return true;
  };

  /* UI render for a card */
  const RenderCard = ({ taskId }: { taskId: ID }) => {
    const t = board.tasks[taskId];
    if (!t || !matches(t)) return null;
    const due = t.dueAt ? new Date(t.dueAt).toLocaleDateString() : "";
    const isPast = t.dueAt ? t.dueAt < Date.now() : false;

    return (
      <div draggable onDragStart={(e) => onDragStart(e, t.id, findTaskColumn(t.id) ?? TODO_ID)} className="card" onDoubleClick={() => openEdit(t.id)}>
        <button onClick={() => deleteTask(t.id)} className="card-remove" aria-label="Delete task">×</button>

        <div className="card-title">{t.title}</div>
        <div className="card-desc line-clamp-2">{t.description}</div>

        <div className="card-footer">
          <div className="card-left">
            {t.labels.map((l) => (
              <LabelBadge key={l.id} name={l.name} />
            ))}
            <div className="priority-pill">{t.priority}</div>
          </div>

          <div className="card-right">{due && <span className={isPast ? "due-past" : ""}>{due}</span>}</div>
        </div>
      </div>
    );
  };

  // reset board (with confirm)
  const resetBoard = async () => {
    const ok = await showConfirm("Are you sure you want to reset the board? All data will be removed.");
    if (!ok) return;
    localStorage.removeItem(LS_KEY);
    setBoard(defaultBoard());
  };

  // toggle dark mode
  const toggleDark = () => setBoard((b) => ({ ...b, darkMode: !b.darkMode }));

  // helper: set sortBy to priority (used by 'الویت' button)
  const setSortToPriority = () => setSortBy((s) => (s === "priority" ? "none" : "priority"));

  // helper: toggle asc/desc
  const toggleSortOrder = () => setSortOrder((o) => (o === "asc" ? "desc" : "asc"));

  // اضافه کردن ستون جدید
  const addColumn = () => {
    const title = prompt("Enter column title:");
    if (!title) return;

    const newCol = {
      id: uid("col"),
      title: title,
      taskIds: []
    };

    setBoard(b => ({
      ...b,
      columns: [...b.columns, newCol]
    }));
  };

  // حذف ستون و مدیریت منطقی تسک‌ها
  const deleteColumn = async (columnId: ID) => {
    if (board.columns.length <= 1) {
      alert("You must have at least one column!");
      return;
    }

    const ok = await showConfirm("Delete this column? Tasks will be moved to the first column.");
    if (!ok) return;

    setBoard(b => {
      const targetCol = b.columns.find(c => c.id === columnId);
      const otherCols = b.columns.filter(c => c.id !== columnId);

      // انتقال تسک‌ها به ستون اول (منطق مدیریتی)
      if (targetCol && targetCol.taskIds.length > 0) {
        otherCols[0].taskIds = [...otherCols[0].taskIds, ...targetCol.taskIds];
      }

      return {
        ...b,
        columns: otherCols
      };
    });
  };


  return (
    <div className={`app-root ${board.darkMode ? "dark" : ""}`}>
      <div className="container">
        {/* TOP BAR */}
        <header className="top-bar">
          <div className="top-left">
            <div className="app-title">To Do <span className="muted">{counts.todo}</span></div>

            <div className="labels-summary">
              {allLabels.slice(0, 4).map((l) => (
                <div key={l.name} className="label-summary-item">
                  <div className="label-summary-name">{l.name}</div>
                  <div className="label-summary-count">{l.count}</div>
                </div>
              ))}
              <div className="sep">|</div>
              <div className="past-due">Past Due <span className="past-due-count">{pastDueCount}</span></div>
            </div>
          </div>

          <div className="top-right">
            <div className="search-wrapper">
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search..." className="input" />
              <svg className="search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                <path strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15z" />
              </svg>
            </div>

            <button onClick={resetBoard} className="btn btn-danger">Reset</button>
          </div>
        </header>

        {/* FILTER ROW */}
        <div className="filter-row">
          <span className="label-inline">Filter:</span>

          <select className="select" value={selectedLabel} onChange={(e) => setSelectedLabel(e.target.value)}>
            <option value="">All labels</option>
            {allLabels.map((l) => (
              <option key={l.name} value={l.name}>{l.name}</option>
            ))}
          </select>

          <select className="select" value={selectedPriority} onChange={(e) => setSelectedPriority(e.target.value as any)}>
            <option value="all">All priorities</option>
            <option value={PRIORITY.High}>High</option>
            <option value={PRIORITY.Medium}>Medium</option>
            <option value={PRIORITY.Low}>Low</option>
          </select>

          <span className="label-inline">Sort (effect task swap):</span>
          <button
            className="btn small"
            onClick={toggleSortCriteria}
            type="button"
          >
            {getSortLabel()}
          </button>

          <button className="btn small" onClick={toggleSortOrder} type="button">
            {sortOrder === "asc" ? "↑" : "↓"}
          </button>
          <span className="label-inline">theme:</span>
          <button className="btn small" onClick={() => setBoard((b) => ({ ...b, darkMode: !b.darkMode }))} type="button">{board.darkMode ? "Light" : "Dark"}</button>
        </div>

        {/* BOARD */}
        <main className="board-wrap" style={{ paddingBottom: 24 }}>
          <div className="board">
            {board.columns.map((col) => (
              <section key={col.id} className="column">
                <div className="column-header">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <h3 className="column-title">{col.title}</h3>
                    <div className="column-count">{col.taskIds.length}</div>
                  </div>
                  {/* دکمه حذف ستون */}
                  <button
                    onClick={() => deleteColumn(col.id)}
                    className="btn-icon small"
                    title="Delete Column"
                  >
                    ×
                  </button>
                </div>

                <div onDragOver={onDragOver} onDrop={(e) => onDrop(e, col.id)} className="column-body">
                  {sortTasks(col.taskIds.map((id) => board.tasks[id]).filter(Boolean as any)).map((t) => (
                    <RenderCard key={t.id} taskId={t.id} />
                  ))}

                  <div className="add-task">
                    <button onClick={() => openCreate(col.id)} type="button" className="btn btn-block">+ Add Task</button>
                  </div>
                </div>
              </section>
            ))}

            {/* دکمه اضافه کردن ستون جدید در انتهای برد */}
            <section className="column add-column-placeholder">
              <button onClick={addColumn} className="btn btn-block btn-outline" style={{ height: '100px', borderStyle: 'dashed' }}>
                + Add New Column
              </button>
            </section>
          </div>
        </main>

        <footer className="footer" />
      </div>

      {/* Task modal */}
      {taskModalOpen && (
        <div className="modal-root">
          <div className="modal-card">
            <div className="modal-header">
              <h3>{editingTaskId ? "Edit Task" : "New Task"}</h3>
              <button onClick={() => { setTaskModalOpen(false); setPendingCreateId(null); }} className="btn-icon" type="button">✕</button>
            </div>

            <div className="modal-body">
              <div className="field">
                <label>Title</label>
                <input className="input" value={formTitle} onChange={(e) => setFormTitle(e.target.value)} />
              </div>
              <div className="field">
                <label>Description</label>
                <textarea className="textarea" value={formDesc} onChange={(e) => setFormDesc(e.target.value)} />
              </div>

              <div className="form-row">
                <div className="flex-1">
                  <label>Labels (comma separated)</label>
                  <input className="input" value={formLabels} onChange={(e) => setFormLabels(e.target.value)} />
                </div>

                <div>
                  <label>Priority</label>
                  <select className="select" value={formPriority} onChange={(e) => setFormPriority(e.target.value as Priority)}>
                    <option value={PRIORITY.Low}>Low</option>
                    <option value={PRIORITY.Medium}>Medium</option>
                    <option value={PRIORITY.High}>High</option>
                  </select>
                </div>

                <div>
                  <label>Column</label>
                  <select className="select" value={formColumnId} onChange={(e) => setFormColumnId(e.target.value)}>
                    {board.columns.map((c) => (
                      <option key={c.id} value={c.id}>{c.title}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Due date */}
              <div className="field">
                <label>Due date</label>
                <input type="date" className="input" value={formDueDate} onChange={(e) => setFormDueDate(e.target.value)} />
              </div>

              <div className="modal-actions">
                <button className="btn btn-outline" onClick={() => { setTaskModalOpen(false); setPendingCreateId(null); }} type="button">Cancel</button>
                <button className="btn btn-primary" onClick={saveTaskFromForm} type="button" disabled={saving}>{saving ? "Saving..." : "Save"}</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ConfirmProvider>
      <AppInner />
    </ConfirmProvider>
  );
}
