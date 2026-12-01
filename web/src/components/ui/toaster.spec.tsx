import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { it, expect } from 'vitest';
import { useToast, Toaster } from './toaster';

function Ping() {
  const toast = useToast();
  return (
    <button type="button" onClick={() => toast('Filed the ticket')}>
      File
    </button>
  );
}

it('announces a success in a live region', async () => {
  const user = userEvent.setup();
  render(
    <Toaster>
      <Ping />
    </Toaster>,
  );

  await user.click(screen.getByRole('button', { name: 'File' }));

  expect(await screen.findByRole('status')).toHaveTextContent('Filed the ticket');
});
