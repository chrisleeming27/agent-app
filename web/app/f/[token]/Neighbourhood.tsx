import {
  type Group,
  type Neighbourhood as N,
  distance,
  isStale,
  links,
  nzDate,
  routeLine,
  schoolType,
  shortSource,
} from "@/lib/shared/neighbourhood";

// What's around the property, from public data the agent has checked.
// Every row names its source; each group says when it was checked.
// On the web each group folds open and closed, and names link out to the
// school's Ministry page, the stop's Metlink departures, or a map.
export function Neighbourhood({ n, address }: { n: N; address: string }) {
  const { schools, transport, places } = n.data;
  const point = typeof n.lat === "number" && typeof n.lng === "number" ? { lat: n.lat, lng: n.lng } : null;
  return (
    <>
      {point && (
        <p className="map-links small">
          See it on a map:{" "}
          <a href={links.googleMaps(point.lat, point.lng)} target="_blank" rel="noreferrer">
            Google Maps
          </a>
          {" · "}
          <a href={links.appleMaps(point.lat, point.lng, address)} target="_blank" rel="noreferrer">
            Apple Maps
          </a>
        </p>
      )}

      {schools && (
        <Block title="School zones" group={schools}>
          {schools.status === "ok" && schools.items.length === 0 ? (
            <Row label="Enrolment zones" value="No school zones cover this address" tag={shortSource("schools")} record />
          ) : (
            <>
              <p className="small muted nb-note">This address is in the home zone for:</p>
              {schools.items.map((s) => (
                <Row
                  key={s.school_id}
                  label={schoolType(s.type)}
                  value={s.name}
                  valueHref={links.school(s.school_id)}
                  tag={shortSource("schools")}
                  record
                />
              ))}
            </>
          )}
          <p className="caption muted nb-note">
            In zone means children who live here have the right to enrol. Zones change, and the school&apos;s written
            description wins over the map: confirm with the school before relying on it.
          </p>
          {isStale(schools.checked_at) && (
            <p className="notice nb-note">This zone check is more than six months old. Ask the agent to check it again.</p>
          )}
        </Block>
      )}

      {transport && (
        <Block title="Public transport" group={transport}>
          {transport.items.map((s) => (
            <Row
              key={s.code}
              label={s.name}
              labelHref={links.metlinkStop(s.code)}
              value={`${distance(s.distance_m)} away`}
              detail={routeLine(s) || undefined}
              tag={shortSource("transport")}
              record
            />
          ))}
          {transport.items.length > 0 && (
            <p className="caption muted nb-note no-print">Tap a stop for live departures on Metlink.</p>
          )}
        </Block>
      )}

      {places && (
        <Block title="Nearby" group={places}>
          {places.items.map((p, i) => (
            <Row
              key={`${p.kind}-${p.name}-${i}`}
              label={p.kind}
              value={p.name}
              valueHref={point ? links.place(p.name, point.lat, point.lng) : undefined}
              detail={`${distance(p.distance_m)} away`}
              tag={shortSource("places")}
            />
          ))}
        </Block>
      )}

      <p className="caption muted nb-note">
        Distances are in a straight line from the property, not walking routes. Broadband options for this address:{" "}
        <a href="https://broadbandmap.nz/" target="_blank" rel="noreferrer">
          broadbandmap.nz
        </a>
        .
      </p>
    </>
  );
}

function Block<T>(props: { title: string; group: Group<T>; children: React.ReactNode }) {
  const { group } = props;
  const count = group.status === "ok" ? group.items.length : 0;
  return (
    <details className="nb-block fold" open>
      <summary className="nb-title">
        <span>{props.title}</span>
        {count > 0 && <span className="fold-count">{count}</span>}
      </summary>
      {group.status === "error" ? (
        <div className="fact">
          <span className="flabel">{props.title}</span>
          <span className="fvalue">
            <span className="unknown">Not known</span>
          </span>
        </div>
      ) : group.items.length === 0 && group.note ? (
        <div className="fact">
          <span className="flabel">{props.title}</span>
          <span className="fvalue">
            <strong>{group.note}</strong>
          </span>
        </div>
      ) : (
        props.children
      )}
      <p className="caption muted nb-source">
        Source:{" "}
        <a href={group.source_url} target="_blank" rel="noreferrer">
          {group.source}
        </a>
        , checked {nzDate(group.checked_at)}.
      </p>
    </details>
  );
}

function Row(props: {
  label: string;
  labelHref?: string;
  value: string;
  valueHref?: string;
  detail?: string;
  tag: string;
  record?: boolean;
}) {
  return (
    <div className="fact">
      <span className="flabel">
        {props.labelHref ? (
          <a href={props.labelHref} target="_blank" rel="noreferrer">
            {props.label}
          </a>
        ) : (
          props.label
        )}
      </span>
      <span className="fvalue">
        <strong>
          {props.valueHref ? (
            <a className="fact-link" href={props.valueHref} target="_blank" rel="noreferrer">
              {props.value}
            </a>
          ) : (
            props.value
          )}
        </strong>
        {props.detail && <span className="small muted">{props.detail}</span>}
        <span className={`tag ${props.record ? "record" : ""}`}>
          <i />
          {props.tag}
        </span>
      </span>
    </div>
  );
}
