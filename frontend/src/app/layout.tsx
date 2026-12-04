import type {Metadata} from 'next';
import './globals.css';
import ConsoleShell from '@/components/ConsoleShell';
export const metadata:Metadata={title:'DocuFlow AI Agent OS',description:'Document intake, human approvals and verified CRM execution.'};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="en"><body><ConsoleShell>{children}</ConsoleShell></body></html>}
