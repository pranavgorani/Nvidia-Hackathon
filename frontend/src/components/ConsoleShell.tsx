"use client";
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {ArrowRight,FileText,ShieldCheck,X} from 'lucide-react';
import {api,getAuthToken} from '@/lib/api';
import {message,type Profile} from '@/lib/types';
import Sidebar from './Sidebar';
import Header from './Header';
import {Brand} from './ConsoleUI';
const ProfileContext=createContext<Profile|null>(null);
export function useProfile(){return useContext(ProfileContext)!}
export default function ConsoleShell({children}:{children:React.ReactNode}){
 const [profile,setProfile]=useState<Profile|null>(null);
 const [checking,setChecking]=useState(true);
 const [creating,setCreating]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
  const menu = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const pathname = usePathname();
 useEffect(()=>{
  let current=true;
  // Remove credentials left in persistent storage by earlier console versions.
  localStorage.removeItem('docuflow_token');
  localStorage.removeItem('docuflow_org_id');
  const reset=()=>{setProfile(null);setError('');setCreating(false);menu.current?.close()};
  window.addEventListener('docuflow-signout',reset);
  if(getAuthToken()) api.auth.getMe().then(p=>{if(current)setProfile(p)}).catch(e=>{if(current)setError(message(e))}).finally(()=>{if(current)setChecking(false)});
  else setChecking(false);
  return ()=>{current=false;window.removeEventListener('docuflow-signout',reset)};
 },[]);
 async function submit(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault();const values=new FormData(e.currentTarget);
  const val=(key:string)=>String(values.get(key)||'');
  setBusy(true);setError('');
  try{
    if(creating) await api.auth.register(val('email').trim(),val('name').trim(),val('password'),val('org').trim());
    else await api.auth.login(val('email').trim(),val('password'));
    setProfile(await api.auth.getMe());
  }catch(reason){setError(message(reason))}finally{setBusy(false)}
 }
  async function enterDemo() {
    setBusy(true);
    setError('');
    try {
      await api.auth.enterDemo();
      setProfile(await api.auth.getMe());
      if (pathname !== '/') router.push('/');
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusy(false);
    }
  }

  if (checking) return <main className="status-box" role="status">Opening workspace…</main>;
  if (!profile) {
    return (
      <main className="auth">
        <div className="auth-intro">
          <Brand />
          <div>
            <div className="pipeline-symbol" aria-hidden="true">
              <FileText />
              <i />
              <ShieldCheck />
            </div>
            <h1>From documents to verified decisions.</h1>
            <p>Review property inquiries, approve CRM changes and trace each execution.</p>
          </div>
        </div>
        <section className="auth-form">
          <h2>{creating ? 'Create your workspace' : 'Sign in to DocuFlow'}</h2>
          <form onSubmit={submit} key={String(creating)}>
            {creating && (
              <>
                <label>
                  Full name
                  <input name="name" autoComplete="name" required maxLength={150} />
                </label>
                <label>
                  Organization
                  <input name="org" autoComplete="organization" required maxLength={150} />
                </label>
              </>
            )}
            <label>
              Email
              <input name="email" type="email" autoComplete="email" required />
            </label>
            <label>
              Password
              <input
                name="password"
                type="password"
                autoComplete={creating ? 'new-password' : 'current-password'}
                required
                minLength={creating ? 8 : 1}
              />
            </label>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button className="primary" disabled={busy}>
              {busy ? 'Opening workspace…' : creating ? 'Create account' : 'Sign in'}
              <ArrowRight size={16} />
            </button>
          </form>
          <div className="actions" style={{ justifyContent: 'space-between', marginTop: 8 }}>
            <button
              type="button"
              className="text-button"
              disabled={busy}
              onClick={() => {
                setCreating(!creating);
                setError('');
              }}
            >
              {creating ? 'Sign in to an existing account' : 'Create account'}
            </button>
            <button type="button" className="secondary" disabled={busy} onClick={enterDemo}>
              Skip sign-in (Demo)
            </button>
          </div>
        </section>
      </main>
    );
  }
 return <ProfileContext.Provider value={profile}><div className="shell"><a className="skip" href="#content">Skip to content</a><aside className="desktop-sidebar"><Sidebar/></aside><dialog ref={menu} className="nav-dialog" aria-label="Navigation"><button className="icon close-nav" onClick={()=>menu.current?.close()} aria-label="Close navigation"><X size={18}/></button><Sidebar close={()=>menu.current?.close()}/></dialog><div className="content"><Header profile={profile} openMenu={()=>menu.current?.showModal()}/><main id="content" className="canvas">{children}</main></div></div></ProfileContext.Provider>
}
