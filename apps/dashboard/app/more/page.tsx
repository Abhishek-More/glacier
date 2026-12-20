import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { Shell, MORE } from '../../components/shell';

export default function Page() {
  return (
    <Shell title="More" section="/more">
      <nav aria-label="More" className="overflow-hidden rounded-[13px] border">
        {MORE.map(({ href, label, icon: Icon }) => (
          <Link key={href} href={href} className="flex h-14 items-center gap-3 border-b px-5 font-medium last:border-b-0 hover:bg-muted/50">
            <Icon size={18} strokeWidth={1.8} className="text-muted-foreground" aria-hidden />
            {label}
            <ChevronRight size={16} className="ml-auto text-muted-foreground" aria-hidden />
          </Link>
        ))}
      </nav>
    </Shell>
  );
}
