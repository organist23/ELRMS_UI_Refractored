import React from 'react';
import { Mail, Briefcase, CalendarDays, Info, Copy, AppWindow } from 'lucide-react';
import { useNotification } from '../../context/NotificationContext';
import profile from '../../developer/profile.json';
import photo from '../../developer/keiphil-guimba.png';
import './developerProfile.css';

// Settings > About: who developed the system and what it is for (read-only, data from src/developer/).
// The email opens Gmail's compose window in the default browser, in the Google account signed in there
// (main.js hands Gmail compose links to the browser instead of opening them inside the app).
// For users who do not use Gmail: "Email app" (this computer's email app, e.g. Outlook) and "Copy".
const DeveloperProfile = () => {
  const { showToast } = useNotification();
  const subject = encodeURIComponent('ELRMS inquiry');
  const composeUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(profile.email)}&su=${subject}`;
  const mailtoUrl = `mailto:${profile.email}?subject=${subject}`;
  const copyEmail = async () => {
    try {
      await navigator.clipboard.writeText(profile.email);
      showToast(`${profile.email} copied to the clipboard.`, 'success');
    } catch {
      showToast(`Could not copy. Select and copy the address instead: ${profile.email}`, 'error');
    }
  };

  return (
  <div className="settings-section animate-fade-in">
    <header className="section-header">
      <h2>About</h2>
      <p>The developer of this system and what it is for.</p>
    </header>

    <section className="dev-card" aria-label="Developer profile">
      <img className="dev-photo" src={photo} alt={`Photo of ${profile.name}`} />
      <div className="dev-body">
        <p className="dev-kicker">Developed by</p>
        <h3 className="dev-name">{profile.name}</h3>
        <p className="dev-title">{profile.title}</p>

        <div className="dev-email-row">
          <a className="dev-email" href={composeUrl} target="_blank" rel="noopener noreferrer" title="Write the email in Gmail (opens in your browser)">
            <Mail size={16} aria-hidden="true" />
            <span>{profile.email}</span>
          </a>
          <a className="dev-copy" href={mailtoUrl} title="Write the email with this computer's email app (e.g. Outlook)">
            <AppWindow size={15} aria-hidden="true" />
            <span>Email app</span>
          </a>
          <button type="button" className="dev-copy" onClick={copyEmail} aria-label="Copy email address" title="Copy email address">
            <Copy size={15} aria-hidden="true" />
            <span>Copy</span>
          </button>
        </div>

        <div className="dev-facts">
          <span className="dev-fact">
            <Briefcase size={14} aria-hidden="true" /> {profile.assignment.type} · {profile.assignment.office}
          </span>
          <span className="dev-fact">
            <CalendarDays size={14} aria-hidden="true" /> {profile.assignment.period}
          </span>
        </div>

        <h4 className="dev-heading">About Me</h4>
        <p className="dev-text">{profile.aboutMe}</p>
      </div>
    </section>

    <section className="dev-system" aria-label="About the system">
      <h4 className="dev-heading">
        <Info size={16} aria-hidden="true" /> About the System
      </h4>
      <p className="dev-system-name">{profile.systemName}</p>

      <h5 className="dev-subheading">Goal</h5>
      <p className="dev-goal">{profile.systemGoal}</p>

      <h5 className="dev-subheading">What it does</h5>
      <ul className="dev-features">
        {profile.systemFeatures.map((f) => (
          <li key={f.title}>
            <strong>{f.title}.</strong> {f.text}
          </li>
        ))}
      </ul>

      <h5 className="dev-subheading">Why the records can be trusted</h5>
      <p className="dev-text">{profile.systemTrust}</p>
    </section>
  </div>
  );
};

export default DeveloperProfile;
