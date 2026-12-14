import React from 'react';
import cardBack from '../../resources/card-back.jpg';

/** First launch, before any Kyara account is connected. */
export const OnboardingHero: React.FC<{ onConnectFirstAccount: () => void }> = ({ onConnectFirstAccount }) => (
  <div className="welcome">
    <div className="welcome__text">
      <div>
        <h1>Ton compte Kyara avance sans toi</h1>
        <p>KyaraPal ouvre tes boosters gratuits, vend tes doublons et suit ta collection.</p>
      </div>
      <ol>
        <li>Connecte ton compte Kyara.</li>
        <li>Ton album se synchronise tout seul.</li>
        <li>Choisis ce que le pilote a le droit de faire.</li>
      </ol>
      <button type="button" className="btn btn--primary" onClick={onConnectFirstAccount}>Connecter mon compte</button>
      <p className="sub">Ta connexion reste sur cet ordinateur. Rien n'est vendu ni acheté tant que tu n'as pas lancé le pilote.</p>
    </div>
    <div className="welcome__cards" aria-hidden="true">
      {[0, 1, 2].map((i) => <img key={i} src={cardBack} alt="" />)}
    </div>
  </div>
);
