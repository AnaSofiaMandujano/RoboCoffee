// Página principal: solo dos roles, Cliente y Administración.
import { Link } from "react-router-dom";
import Icon from "../components/Icon";

export default function Landing() {
  // Only when opened through the PC's network address (then it is the real address for phones);
  // "localhost" would be wrong on a phone, so nothing is shown there.
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  const orderUrl = `${location.host}/order`;
  return (
    <section className="landing">
      <div className="blob a" /><div className="blob b" />
      <div className="landing-inner">
        <div className="landing-logo" aria-hidden="true"><Icon name="robot" size={52} /></div>
        <span className="eyebrow">Café atendido por un robot</span>
        <h1>RoboCoffee</h1>
        <p className="lead">Café de especialidad, llevado hasta tu mesa por nuestro robot mesero OAK9.</p>
        <div className="roles">
          <Link to="/order" className="role" data-testid="role-customer">
            <span className="role-icon"><Icon name="coffee" size={26} /></span>
            <strong>Cliente</strong>
            <small>Elige tu café y relájate</small>
          </Link>
          <Link to="/admin" className="role" data-testid="role-admin">
            <span className="role-icon"><Icon name="chart" size={26} /></span>
            <strong>Administración</strong>
            <small>Pedidos, robot, mesas y análisis</small>
          </Link>
        </div>
        {!local && <p className="join-hint"><Icon name="phone" size={16} /> Pide desde tu celular: <strong>{orderUrl}</strong></p>}
      </div>
    </section>
  );
}
