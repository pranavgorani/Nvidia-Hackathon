"use client";
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {LayoutDashboard,Workflow,FileText,Users,ClipboardCheck,History,Layers,ScrollText,SlidersHorizontal} from 'lucide-react';
import {Brand} from './ConsoleUI';

const links = [
  {href:'/',name:'Overview',icon:LayoutDashboard},{href:'/workspace',name:'Agent Workspace',icon:Workflow},{href:'/documents',name:'Documents',icon:FileText},{href:'/crm',name:'CRM Leads',icon:Users},{href:'/approvals',name:'Approvals',icon:ClipboardCheck},{href:'/automations',name:'Workflow History',icon:History},{href:'/skills',name:'Skills Registry',icon:Layers},{href:'/audit',name:'Audit Trail',icon:ScrollText},{href:'/settings',name:'Settings',icon:SlidersHorizontal}
];
export default function Sidebar({close}:{close?:()=>void}){
 const path=usePathname();
 return <div className="sidebar"><Brand/><nav aria-label="Main navigation">{links.map(({href,name,icon:Icon})=><Link key={href} href={href} aria-current={path===href?'page':undefined} onClick={close}><Icon size={17}/>{name}</Link>)}</nav></div>;
}
