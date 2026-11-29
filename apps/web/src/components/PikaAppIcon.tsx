// The production icon, as GitHub shows the Pika Code app, whatever this build's channel.
import appIconUrl from "../../../../assets/prod/pika-black-web-apple-touch-180.png";

export function PikaAppIcon(props: { readonly className?: string }) {
  return <img src={appIconUrl} alt="" className={props.className} />;
}
