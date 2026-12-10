import React from 'react';
import { Lock, LogIn } from 'lucide-react';

interface OnboardingHeroProps {
  onConnectFirstAccount: () => void;
}

/** Calm, left-aligned native first-launch welcome screen displayed before any Kyara account is connected. */
export const OnboardingHero: React.FC<OnboardingHeroProps> = ({ onConnectFirstAccount }) => {
  return (
    <div className="onboarding-wrap">
      <section className="onboarding-hero" aria-labelledby="onboarding-title">
        <div>
          <h1 id="onboarding-title" className="onboarding-hero__title">Bienvenue sur KyaraPal</h1>
          <p className="onboarding-hero__sub">
            Automatise tes boosters gratuits, vends tes doublons et suis ta collection Kyara — pendant que tu fais autre chose.
          </p>
        </div>

        <div className="onboarding-checklist">
          <div className="onboarding-check-row is-active">
            <span className="onboarding-check-num">1</span>
            <span>Connecte ton compte Kyara</span>
          </div>
          <div className="onboarding-check-row">
            <span className="onboarding-check-num">2</span>
            <span>Synchronisation automatique de ton album</span>
          </div>
          <div className="onboarding-check-row">
            <span className="onboarding-check-num">3</span>
            <span>Active le Pilote auto à ton rythme</span>
          </div>
        </div>

        <button
          type="button"
          className="btn btn--primary"
          style={{ padding: '9px 18px', fontSize: 13 }}
          onClick={onConnectFirstAccount}
        >
          <LogIn size={14} aria-hidden="true" /> Connecter mon compte Kyara
        </button>

        <p className="onboarding-hero__privacy">
          <Lock size={12} aria-hidden="true" /> Ta connexion reste privée sur ton ordinateur. Rien n'est vendu ni acheté sans ton accord.
        </p>
      </section>
    </div>
  );
};
