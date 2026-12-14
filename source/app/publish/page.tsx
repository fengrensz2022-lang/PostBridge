import PortfolioStudio from '../../components/portfolio-studio';
import {showcase} from '../../lib/mode';
import PublishWorkspace from '../../components/publish-workspace';
import '../studio/studio.css';
export default function Page() {
  if(showcase)return <PortfolioStudio publish/>;
  return <PublishWorkspace />;
}
