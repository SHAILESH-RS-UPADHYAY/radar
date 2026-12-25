import { AddKeyDialog } from '@/components/settings/AddKey';

export default function SignedInLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <AddKeyDialog />
    </>
  );
}
