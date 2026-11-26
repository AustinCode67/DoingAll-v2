import { useState } from 'react';
import { Copy, Trash2, UserPlus } from 'lucide-react';
import type { CreatedInvitation, Invitation, Member, Role } from '../../../../shared/api';
import { INVITE_ROLES, invitationSchema } from '../../../../shared/schemas/business';
import { QueryBoundary } from '../../../components/QueryBoundary';
import { Button } from '../../../components/ui/Button';
import { ConfirmDialog, Dialog } from '../../../components/ui/Dialog';
import { Badge, Card } from '../../../components/ui/Display';
import type { FormError } from '../../../components/ui/ErrorSummary';
import { Field, Input, Select } from '../../../components/ui/Field';
import { FormDialog, useDialogState } from '../../../components/ui/FormDialog';
import { Table, type Column } from '../../../components/ui/Table';
import { useToast } from '../../../components/ui/Toast';
import { fieldError, issuesToErrors, serverErrors } from '../../../lib/form';
import { formatDateTime } from '../../../lib/format';
import { INVITATION_STATUS_LABEL, INVITATION_STATUS_TONE, ROLE_LABEL, ROLE_TONE } from '../../../lib/labels';
import { errorMessage } from '../../../lib/session';
import { useWorkspaceCtx } from '../context';
import { useChangeRole, useInvitations, useInvite, useMembers, useRemoveMember, useRevokeInvitation } from '../data';
import { PageHeader } from '../PageHeader';
import shared from '../shared.module.css';

const FIELDS = ['email', 'role'] as const;

function InviteDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (invitation: CreatedInvitation) => void }) {
  const { orgId } = useWorkspaceCtx();
  const invite = useInvite(orgId);
  const [values, setValues] = useState({ email: '', role: 'MEMBER' });
  const [errors, setErrors] = useState<FormError[]>([]);
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title="Invite a team member"
      description="You get a link to send them yourself. No email is sent."
      submitLabel="Create invitation link"
      busyLabel="Creating…"
      busy={invite.isPending}
      errors={errors}
      onSubmit={() => {
        const parsed = invitationSchema.safeParse(values);
        if (!parsed.success) return setErrors(issuesToErrors(parsed.error.issues, 'invite', FIELDS));
        setErrors([]);
        invite.mutate(parsed.data, {
          onSuccess: (created) => {
            onClose();
            onCreated(created);
          },
          onError: (err) => setErrors(serverErrors(err, 'invite', FIELDS)),
        });
      }}
    >
      <Field id="invite-email" label="Their email address" required hint="They must sign in with this address to accept." error={fieldError(errors, 'invite-email')}>
        {(props) => <Input {...props} type="email" inputMode="email" value={values.email} onChange={(e) => setValues((v) => ({ ...v, email: e.target.value }))} autoComplete="off" />}
      </Field>
      <Field id="invite-role" label="Role" required error={fieldError(errors, 'invite-role')}>
        {(props) => (
          <Select {...props} value={values.role} onChange={(e) => setValues((v) => ({ ...v, role: e.target.value }))}>
            {INVITE_ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </Select>
        )}
      </Field>
    </FormDialog>
  );
}

/** The one place the invitation link is shown. Only its hash is stored, so it cannot be shown again. */
function InviteLinkDialog({ open, invitation, onClose }: { open: boolean; invitation: CreatedInvitation | null; onClose: () => void }) {
  const toast = useToast();
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Invitation link"
      description={`Send this link to ${invitation?.email ?? 'them'}. It is shown only once, so copy it now.`}
      footer={<Button onClick={onClose}>Done</Button>}
    >
      <Field id="invite-link" label="Invitation link" required>
        {(props) => <Input {...props} readOnly value={invitation?.inviteUrl ?? ''} onFocus={(e) => e.currentTarget.select()} />}
      </Field>
      <p className={shared.muted}>It works only for {invitation?.email}, and expires on {formatDateTime(invitation?.expiresAt)}.</p>
      <div className={shared.actions}>
        <Button
          variant="secondary"
          icon={<Copy size={18} aria-hidden="true" />}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(invitation?.inviteUrl ?? '');
              toast('Invitation link copied.', 'success');
            } catch {
              toast('Copying is blocked here. Select the link and copy it by hand.', 'info');
            }
          }}
        >
          Copy link
        </Button>
      </div>
    </Dialog>
  );
}

export function TeamPage() {
  const { orgId, isOwner, user } = useWorkspaceCtx();
  const members = useMembers(orgId);
  const invitations = useInvitations(orgId, isOwner);
  const changeRole = useChangeRole(orgId);
  const removeMember = useRemoveMember(orgId);
  const revoke = useRevokeInvitation(orgId);
  const toast = useToast();
  const inviter = useDialogState();
  const link = useDialogState<CreatedInvitation>();
  const removing = useDialogState<Member>();
  const revoking = useDialogState<Invitation>();

  const memberColumns: Column<Member>[] = [
    { key: 'name', header: 'Name', cell: (m) => <span className={shared.tableTitle}>{m.fullName}{m.id === user.id ? ' (you)' : ''}</span> },
    { key: 'email', header: 'Email', cell: (m) => m.email },
    {
      key: 'role',
      header: 'Role',
      cell: (m) =>
        isOwner && m.role !== 'OWNER' ? (
          <Select
            aria-label={`Role of ${m.fullName}`}
            value={m.role}
            aria-busy={changeRole.isPending || undefined}
            onChange={(event) => {
              if (changeRole.isPending) return;
              const role = event.target.value as Exclude<Role, 'OWNER'>;
              changeRole.mutate(
                { userId: m.id, role },
                { onSuccess: () => toast(`${m.fullName} is now ${ROLE_LABEL[role]}.`, 'success'), onError: (err) => toast(errorMessage(err), 'error') },
              );
            }}
          >
            {INVITE_ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </Select>
        ) : (
          <Badge tone={ROLE_TONE[m.role]}>{ROLE_LABEL[m.role]}</Badge>
        ),
    },
    { key: 'joined', header: 'Joined', cell: (m) => formatDateTime(m.joinedAt) },
  ];
  if (isOwner) {
    memberColumns.push({
      key: 'actions',
      header: 'Actions',
      cell: (m) =>
        m.role === 'OWNER' ? null : (
          <Button variant="secondary" size="sm" icon={<Trash2 size={16} aria-hidden="true" />} aria-label={`Remove ${m.fullName}`} onClick={() => removing.show(m)}>
            Remove
          </Button>
        ),
    });
  }

  const invitationColumns: Column<Invitation>[] = [
    { key: 'email', header: 'Email', cell: (i) => <span className={shared.tableTitle}>{i.email}</span> },
    { key: 'role', header: 'Role', cell: (i) => ROLE_LABEL[i.role] },
    { key: 'status', header: 'Status', cell: (i) => <Badge tone={INVITATION_STATUS_TONE[i.status]}>{INVITATION_STATUS_LABEL[i.status]}</Badge> },
    { key: 'expires', header: 'Expires', cell: (i) => formatDateTime(i.expiresAt) },
    {
      key: 'actions',
      header: 'Actions',
      cell: (i) =>
        i.status === 'PENDING' ? (
          <Button variant="secondary" size="sm" aria-label={`Revoke invitation for ${i.email}`} onClick={() => revoking.show(i)}>
            Revoke
          </Button>
        ) : null,
    },
  ];

  return (
    <div className={shared.page}>
      <PageHeader
        title="Team"
        description={isOwner ? 'Members of this workspace and the people you have invited.' : 'Members of this workspace. Only the owner can change roles or invite people.'}
        actions={
          isOwner ? (
            <Button icon={<UserPlus size={18} aria-hidden="true" />} onClick={() => inviter.show()}>
              Invite member
            </Button>
          ) : null
        }
      />
      <Card as="section" title="Members">
        <QueryBoundary query={members} label="Loading members…" lines={3}>
          {(data) => <Table caption="Members" captionHidden columns={memberColumns} rows={data.items} rowKey={(m) => m.id} />}
        </QueryBoundary>
      </Card>
      {isOwner ? (
        <Card as="section" title="Invitations">
          <QueryBoundary query={invitations} label="Loading invitations…" lines={3}>
            {(data) => (
              <Table caption="Invitations" captionHidden columns={invitationColumns} rows={data.items} rowKey={(i) => i.id} empty={<p className={shared.muted}>No invitations yet. Use "Invite member" to create a link.</p>} />
            )}
          </QueryBoundary>
        </Card>
      ) : null}
      <InviteDialog key={inviter.id} open={inviter.open} onClose={inviter.hide} onCreated={(created) => link.show(created)} />
      <InviteLinkDialog key={`link-${link.id}`} open={link.open} invitation={link.item} onClose={link.hide} />
      <ConfirmDialog
        open={removing.open}
        title="Remove this member?"
        message={`Remove ${removing.item?.fullName ?? 'this member'} from the workspace? Their tasks become unassigned.`}
        confirmLabel="Remove member"
        danger
        onCancel={removing.hide}
        onConfirm={async () => {
          try {
            await removeMember.mutateAsync(removing.item!.id);
            toast('Member removed.', 'success');
          } catch (err) {
            toast(errorMessage(err), 'error');
          }
          removing.hide();
        }}
      />
      <ConfirmDialog
        open={revoking.open}
        title="Revoke this invitation?"
        message={`The link sent to ${revoking.item?.email ?? 'this person'} will stop working.`}
        confirmLabel="Revoke invitation"
        danger
        onCancel={revoking.hide}
        onConfirm={async () => {
          try {
            await revoke.mutateAsync(revoking.item!.id);
            toast('Invitation revoked.', 'success');
          } catch (err) {
            toast(errorMessage(err), 'error');
          }
          revoking.hide();
        }}
      />
    </div>
  );
}
