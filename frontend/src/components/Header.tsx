"use client";
import {Building2,LogOut,Menu} from 'lucide-react';
import type {Profile} from '@/lib/types';
import {signOut} from '@/lib/api';
export default function Header({profile,openMenu}:{profile:Profile;openMenu:()=>void}){
 return <header className="topbar"><button className="icon mobile-menu" aria-label="Open navigation" onClick={openMenu}><Menu size={20}/></button><Building2 size={17} className="org-icon"/><div className="org">{profile.current_organization.name}</div><div className="account"><span>{profile.user.full_name}</span><small>{profile.current_organization.role}</small></div><button className="icon" title="Sign out" aria-label="Sign out" onClick={signOut}><LogOut size={17}/></button></header>;
}
