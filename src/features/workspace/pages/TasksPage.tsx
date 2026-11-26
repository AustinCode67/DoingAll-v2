import { useState } from 'react';
import { ClipboardList, Pencil, Plus, Trash2 } from 'lucide-react';
import type { Priority, Task, TaskStatus } from '../../../../shared/api';
import { PRIORITIES, TASK_STATUSES, taskSchema } from '../../../../shared/schemas/business';
import { QueryBoundary } from '../../../components/QueryBoundary';
import { Button } from '../../../components/ui/Button';
import { ConfirmDialog } from '../../../components/ui/Dialog';
import { Badge, EmptyState } from '../../../components/ui/Display';
import type { FormError } from '../../../components/ui/ErrorSummary';
import { Field, Input, Select, Textarea } from '../../../components/ui/Field';
import { FormDialog, useDialogState } from '../../../components/ui/FormDialog';
import { Pagination } from '../../../components/ui/Pagination';
import { Table, type Column } from '../../../components/ui/Table';
import { useToast } from '../../../components/ui/Toast';
import { fieldError, issuesToErrors, serverErrors } from '../../../lib/form';
import { formatDate } from '../../../lib/format';
import { PRIORITY_LABEL, PRIORITY_TONE, TASK_STATUS_LABEL, TASK_STATUS_TONE } from '../../../lib/labels';
import { useWorkspaceCtx } from '../context';
import { useDeleteTask, useMembers, useSaveTask, useTasks, useTaskStatus } from '../data';
import { FilterChips, SearchField, useUrlParams } from '../list-controls';
import { PageHeader } from '../PageHeader';
import shared from '../shared.module.css';

const LIST_PAGE_SIZE = 20;
const BOARD_LIMIT = 100; // the API's maximum page size
const FIELDS = ['title', 'description', 'status', 'priority', 'dueDate', 'assignedTo'] as const;

/**
 * Changes a task's status with a labelled select (works with keyboard and screen readers; no
 * drag-and-drop needed). Members may change only the tasks assigned to them.
 */
function TaskStatusSelect({ task }: { task: Task }) {
  const { orgId, canWrite, user } = useWorkspaceCtx();
  const change = useTaskStatus(orgId);
  const toast = useToast();
  if (!canWrite && task.assignee?.id !== user.id) return <Badge tone={TASK_STATUS_TONE[task.status]}>{TASK_STATUS_LABEL[task.status]}</Badge>;
  return (
    <Select
      aria-label={`Status of ${task.title}`}
      data-task-select={task.id}
      value={task.status}
      aria-busy={change.isPending || undefined}
      onChange={(event) => {
        if (change.isPending) return;
        const status = event.target.value as TaskStatus;
        change.mutate(
          { id: task.id, status },
          {
            onSuccess: () => {
              toast(`Moved "${task.title}" to ${TASK_STATUS_LABEL[status]}.`, 'success');
              // The card may now sit in another column, so give focus back to its select.
              setTimeout(() => document.querySelector<HTMLElement>(`[data-task-select="${task.id}"]`)?.focus(), 50);
            },
            onError: (err) => toast(serverErrors(err, 'task', FIELDS)[0]!.message, 'error'),
          },
        );
      }}
    >
      {TASK_STATUSES.map((s) => (
        <option key={s} value={s}>
          {TASK_STATUS_LABEL[s]}
        </option>
      ))}
    </Select>
  );
}

function DueDate({ task }: { task: Task }) {
  return (
    <span className={shared.badges}>
      {formatDate(task.dueDate)}
      {task.isOverdue ? <Badge tone="danger">Overdue</Badge> : null}
    </span>
  );
}

function TaskActions({ task, onEdit, onDelete }: { task: Task; onEdit: () => void; onDelete: () => void }) {
  return (
    <div className={shared.cellActions}>
      <Button variant="secondary" size="sm" icon={<Pencil size={16} aria-hidden="true" />} aria-label={`Edit ${task.title}`} onClick={onEdit}>
        Edit
      </Button>
      <Button variant="secondary" size="sm" icon={<Trash2 size={16} aria-hidden="true" />} aria-label={`Delete ${task.title}`} onClick={onDelete}>
        Delete
      </Button>
    </div>
  );
}

function TaskDialog({ open, task, onClose }: { open: boolean; task: Task | null; onClose: () => void }) {
  const { orgId } = useWorkspaceCtx();
  const members = useMembers(orgId);
  const save = useSaveTask(orgId);
  const toast = useToast();
  const [values, setValues] = useState({
    title: task?.title ?? '',
    description: task?.description ?? '',
    status: task?.status ?? 'TODO',
    priority: task?.priority ?? 'MEDIUM',
    dueDate: task?.dueDate ?? '',
    assignedTo: task?.assignee?.id ?? '',
  });
  const [errors, setErrors] = useState<FormError[]>([]);
  const set = (field: keyof typeof values) => (event: { target: { value: string } }) => setValues((v) => ({ ...v, [field]: event.target.value }));

  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={task ? 'Edit task' : 'Add a task'}
      submitLabel={task ? 'Save changes' : 'Add task'}
      busy={save.isPending}
      errors={errors}
      onSubmit={() => {
        const parsed = taskSchema.safeParse({ ...values, dueDate: values.dueDate || null, assignedTo: values.assignedTo || null });
        if (!parsed.success) return setErrors(issuesToErrors(parsed.error.issues, 'task', FIELDS));
        setErrors([]);
        save.mutate(
          { id: task?.id, input: parsed.data },
          {
            onSuccess: () => {
              toast(task ? 'Task updated.' : 'Task added.', 'success');
              onClose();
            },
            onError: (err) => setErrors(serverErrors(err, 'task', FIELDS)),
          },
        );
      }}
    >
      <Field id="task-title" label="Title" required error={fieldError(errors, 'task-title')}>
        {(props) => <Input {...props} value={values.title} maxLength={180} onChange={set('title')} autoComplete="off" />}
      </Field>
      <Field id="task-description" label="Description" error={fieldError(errors, 'task-description')}>
        {(props) => <Textarea {...props} rows={3} value={values.description} maxLength={2000} onChange={set('description')} />}
      </Field>
      <div className={shared.formGrid}>
        <Field id="task-status" label="Status" required error={fieldError(errors, 'task-status')}>
          {(props) => (
            <Select {...props} value={values.status} onChange={set('status')}>
              {TASK_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {TASK_STATUS_LABEL[s]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field id="task-priority" label="Priority" required error={fieldError(errors, 'task-priority')}>
          {(props) => (
            <Select {...props} value={values.priority} onChange={set('priority')}>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_LABEL[p]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field id="task-dueDate" label="Due date" error={fieldError(errors, 'task-dueDate')}>
          {(props) => <Input {...props} type="date" value={values.dueDate} onChange={set('dueDate')} />}
        </Field>
        <Field id="task-assignedTo" label="Assigned to" error={fieldError(errors, 'task-assignedTo')}>
          {(props) => (
            <Select {...props} value={values.assignedTo} onChange={set('assignedTo')}>
              <option value="">Unassigned</option>
              {members.data?.items.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.fullName}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
    </FormDialog>
  );
}

export function TasksPage() {
  const { orgId, canWrite } = useWorkspaceCtx();
  const url = useUrlParams();
  const view = url.get('view') === 'board' ? 'board' : 'list';
  const filters = { q: url.get('q'), priority: url.get('priority'), assignee: url.get('assignee'), overdue: url.get('overdue') === 'true', sort: url.get('sort') };
  const status = view === 'list' ? url.get('status') : '';
  const tasks = useTasks(orgId, view === 'board' ? { ...filters, pageSize: BOARD_LIMIT } : { ...filters, status, page: url.page, pageSize: LIST_PAGE_SIZE });
  const members = useMembers(orgId);
  const editor = useDialogState<Task>();
  const remover = useDialogState<Task>();
  const del = useDeleteTask(orgId);
  const toast = useToast();

  const columns: Column<Task>[] = [
    { key: 'title', header: 'Task', cell: (t) => <span className={shared.tableTitle}>{t.title}</span> },
    { key: 'status', header: 'Status', cell: (t) => <TaskStatusSelect task={t} /> },
    { key: 'priority', header: 'Priority', cell: (t) => <Badge tone={PRIORITY_TONE[t.priority]}>{PRIORITY_LABEL[t.priority]}</Badge> },
    { key: 'due', header: 'Due', cell: (t) => <DueDate task={t} /> },
    { key: 'assignee', header: 'Assigned to', cell: (t) => t.assignee?.fullName ?? 'Unassigned' },
  ];
  if (canWrite) columns.push({ key: 'actions', header: 'Actions', cell: (t) => <TaskActions task={t} onEdit={() => editor.show(t)} onDelete={() => remover.show(t)} /> });

  const filtered = Boolean(filters.q || filters.priority || filters.assignee || filters.overdue || status);

  return (
    <div className={shared.page}>
      <PageHeader
        title="Tasks"
        description="Everything that needs doing, as a list or a board."
        actions={
          canWrite ? (
            <Button icon={<Plus size={18} aria-hidden="true" />} onClick={() => editor.show()}>
              Add task
            </Button>
          ) : null
        }
      />
      <div className={shared.toolbar}>
        <SearchField id="task-search" label="Search tasks" value={filters.q} onSearch={(text) => url.set({ q: text })} />
        <div className={shared.filter}>
          <Field id="task-filter-priority" label="Priority" required>
            {(props) => (
              <Select {...props} value={filters.priority} onChange={(e) => url.set({ priority: e.target.value })}>
                <option value="">All priorities</option>
                {PRIORITIES.map((p: Priority) => (
                  <option key={p} value={p}>
                    {PRIORITY_LABEL[p]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <div className={shared.filter}>
          <Field id="task-filter-assignee" label="Assigned to" required>
            {(props) => (
              <Select {...props} value={filters.assignee} onChange={(e) => url.set({ assignee: e.target.value })}>
                <option value="">Anyone</option>
                <option value="me">Me</option>
                <option value="unassigned">Unassigned</option>
                {members.data?.items.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.fullName}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <div className={shared.filter}>
          <Field id="task-filter-sort" label="Sort by" required>
            {(props) => (
              <Select {...props} value={filters.sort} onChange={(e) => url.set({ sort: e.target.value })}>
                <option value="">Newest first</option>
                <option value="due">Due date</option>
              </Select>
            )}
          </Field>
        </div>
        <label className={shared.check}>
          <input type="checkbox" checked={filters.overdue} onChange={(e) => url.set({ overdue: e.target.checked ? 'true' : null })} />
          Overdue only
        </label>
      </div>
      <div role="group" aria-label="View" className={shared.chips}>
        <Button size="sm" variant={view === 'list' ? 'primary' : 'secondary'} aria-pressed={view === 'list'} onClick={() => url.set({ view: null })}>
          List view
        </Button>
        <Button size="sm" variant={view === 'board' ? 'primary' : 'secondary'} aria-pressed={view === 'board'} onClick={() => url.set({ view: 'board' })}>
          Board view
        </Button>
      </div>
      <QueryBoundary query={tasks} label="Loading tasks…">
        {(data) => {
          const empty = (
            <EmptyState
              titleAs="h2"
              icon={<ClipboardList size={28} aria-hidden="true" />}
              title={filtered ? 'No tasks match' : 'No tasks yet'}
              action={
                canWrite && !filtered ? (
                  <Button icon={<Plus size={18} aria-hidden="true" />} onClick={() => editor.show()}>
                    Add your first task
                  </Button>
                ) : undefined
              }
            >
              {filtered ? 'Try different filters.' : 'Tasks you add, or that a workflow launches, appear here.'}
            </EmptyState>
          );
          if (view === 'board') {
            return data.items.length === 0 ? (
              empty
            ) : (
              <>
                {data.total > BOARD_LIMIT ? (
                  <p className={shared.muted}>
                    Showing the first {BOARD_LIMIT} of {data.total} tasks. Use the filters to narrow the board.
                  </p>
                ) : null}
                <div className={shared.board}>
                  {TASK_STATUSES.map((s) => {
                    const items = data.items.filter((t) => t.status === s);
                    return (
                      <section key={s} className={shared.column} aria-labelledby={`col-${s}`}>
                        <h2 id={`col-${s}`}>
                          {TASK_STATUS_LABEL[s]} ({items.length})
                        </h2>
                        {items.length === 0 ? <p className={shared.muted}>No tasks here.</p> : null}
                        <ul className={`${shared.stack} ${shared.plain}`}>
                          {items.map((t) => (
                            <li key={t.id}>
                              <article className={shared.taskCard}>
                                <h3>{t.title}</h3>
                                <div className={shared.badges}>
                                  <Badge tone={PRIORITY_TONE[t.priority]}>{PRIORITY_LABEL[t.priority]}</Badge>
                                  <DueDate task={t} />
                                </div>
                                <p className={shared.muted}>{t.assignee?.fullName ?? 'Unassigned'}</p>
                                <TaskStatusSelect task={t} />
                                {canWrite ? <TaskActions task={t} onEdit={() => editor.show(t)} onDelete={() => remover.show(t)} /> : null}
                              </article>
                            </li>
                          ))}
                        </ul>
                      </section>
                    );
                  })}
                </div>
              </>
            );
          }
          return (
            <>
              <FilterChips
                label="Filter by status"
                value={status}
                onChange={(value) => url.set({ status: value })}
                options={[
                  { value: '', label: 'All', count: TASK_STATUSES.reduce((sum, s) => sum + data.statusCounts[s], 0) },
                  ...TASK_STATUSES.map((s: TaskStatus) => ({ value: s, label: TASK_STATUS_LABEL[s], count: data.statusCounts[s] })),
                ]}
              />
              <Table caption="Tasks" captionHidden columns={columns} rows={data.items} rowKey={(t) => t.id} empty={empty} />
              <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onChange={(page) => url.set({ page: String(page) })} label="Task pages" />
            </>
          );
        }}
      </QueryBoundary>
      <TaskDialog key={editor.id} open={editor.open} task={editor.item} onClose={editor.hide} />
      <ConfirmDialog
        open={remover.open}
        title="Delete task?"
        message={`Delete "${remover.item?.title ?? 'this task'}"? This cannot be undone.`}
        confirmLabel="Delete task"
        danger
        onCancel={remover.hide}
        onConfirm={async () => {
          try {
            await del.mutateAsync(remover.item!.id);
            toast('Task deleted.', 'success');
          } catch (err) {
            toast(serverErrors(err, 'task', FIELDS)[0]!.message, 'error');
          }
          remover.hide();
        }}
      />
    </div>
  );
}
