import { Link2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';

import { parseInvitationToken } from '@/features/workspaces/invitationToken';
import { Button } from '@/shared/ui/Button';
import { Input } from '@/shared/ui/Input';
import { Modal } from '@/shared/ui/Modal';

/** "Have an invitation link?" on the sign-in page (mockup page 1). */
export function InviteLinkButton() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | undefined>();

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const token = parseInvitationToken(value);
    if (!token) {
      setError('Paste the full link, e.g. https://…/invite/abc123');
      return;
    }
    setOpen(false);
    navigate(`/invite/${token}`);
  };

  return (
    <>
      <Button
        variant="secondary"
        fullWidth
        onClick={() => setOpen(true)}
        leftIcon={<Link2 className="size-4" aria-hidden="true" />}
      >
        Join with an invitation link
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Join with an invitation link"
        description="Paste the link a workspace admin shared with you."
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="invite-link-form">
              Continue
            </Button>
          </>
        }
      >
        <form id="invite-link-form" onSubmit={onSubmit} noValidate>
          <Input
            label="Invitation link"
            placeholder="https://…/invite/…"
            value={value}
            error={error}
            onChange={(event) => {
              setValue(event.target.value);
              setError(undefined);
            }}
          />
        </form>
      </Modal>
    </>
  );
}
