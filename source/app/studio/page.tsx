import PortfolioStudio from '../../components/portfolio-studio';
import {showcase} from '../../lib/mode';
import StudioWorkspace from '../../components/studio-workspace';
import './studio.css';
export default function Page() {
  if(showcase)return <PortfolioStudio />;
  return <StudioWorkspace />;
}
