import { ConfirmActionButton, TrashIcon } from "@/components/confirm-action-button";
import { he } from "@/lib/i18n/he";
import { deleteUserAction, setUserDisabledAction } from "@/server/admin/actions";

/** Disable/enable/delete controls for one account, with confirmation on destructive actions. */
export function AdminUserDangerActions({
  userId,
  username,
  disabled,
  isSelf,
}: {
  userId: string;
  username: string;
  disabled: boolean;
  isSelf: boolean;
}) {
  if (isSelf) {
    return <p className="text-sm text-muted">{he.admin.users.selfNotice}</p>;
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {disabled ? (
        <form action={setUserDisabledAction}>
          <input type="hidden" name="id" value={userId} />
          <input type="hidden" name="disabled" value="0" />
          <button type="submit" className="btn-secondary">
            {he.admin.users.enable}
          </button>
        </form>
      ) : (
        <ConfirmActionButton
          action={setUserDisabledAction}
          id={userId}
          extraFields={{ disabled: "1" }}
          trigger={he.admin.users.disable}
          ariaLabel={`${he.admin.users.disable}: ${username}`}
          triggerClassName="btn-danger"
          dialogTitle={he.admin.users.disableTitle}
          dialogBody={he.admin.users.disableBody(username)}
          confirmLabel={he.admin.users.disableConfirm}
          cancelLabel={he.common.cancel}
        />
      )}

      <ConfirmActionButton
        action={deleteUserAction}
        id={userId}
        trigger={
          <span className="flex items-center gap-1.5">
            <TrashIcon className="size-4" />
            {he.admin.users.delete}
          </span>
        }
        ariaLabel={`${he.admin.users.delete}: ${username}`}
        triggerClassName="btn-danger"
        dialogTitle={he.admin.users.deleteTitle}
        dialogBody={he.admin.users.deleteBody(username)}
        confirmLabel={he.admin.users.deleteConfirm}
        cancelLabel={he.common.cancel}
      />
    </div>
  );
}
