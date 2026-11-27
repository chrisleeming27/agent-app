import {
  type Group,
  type Neighbourhood as N,
  distance,
  isStale,
  nzDate,
  routeLine,
  schoolType,
  shortSource,
} from "@/lib/shared/neighbourhood";

// What's around the property, from public data the agent has checked.
// Every row names its source; each group says when it was checked.
export function Neighbourhood({ n }: { n: N }) {
  const { schools, transport, places } = n.data;
  return (
    <>
      {schools && (
        <Block title="School zones" group={schools} groupKey="schools">
          {schools.status === "ok" && schools.items.length === 0 ? (
            <Row label="Enrolment zones" value="No school zones cover this address" tag={shortSource("schools")} record />
          ) : (
            <>
              <p className="small muted nb-note">This address is in the home zone for:</p>
              {schools.items.map((s) => (
                <Row key={s.school_id} label={schoolType(s.type)} value={s.name} tag={shortSource("schools")} record />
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
        <Block title="Public transport" group={transport} groupKey="transport">
          {transport.items.map((s) => (
            <Row
              key={s.code}
              label={s.name}
              value={`${distance(s.distance_m)} away`}
              detail={routeLine(s) || undefined}
              tag={shortSource("transport")}
              record
            />
          ))}
        </Block>
      )}

      {places && (
        <Block title="Nearby" group={places} groupKey="places">
          {places.items.map((p, i) => (
            <Row key={`${p.kind}-${p.name}-${i}`} label={p.kind} value={p.name} detail={`${distance(p.distance_m)} away`} tag={shortSource("places")} />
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

function Block<T>(props: { title: string; group: Group<T>; groupKey: string; children: React.ReactNode }) {
  const { group } = props;
  return (
    <div className="nb-block">
      <h3 className="nb-title">{props.title}</h3>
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
    </div>
  );
}

function Row(props: { label: string; value: string; detail?: string; tag: string; record?: boolean }) {
  return (
    <div className="fact">
      <span className="flabel">{props.label}</span>
      <span className="fvalue">
        <strong>{props.value}</strong>
        {props.detail && <span className="small muted">{props.detail}</span>}
        <span className={`tag ${props.record ? "record" : ""}`}>
          <i />
          {props.tag}
        </span>
      </span>
    </div>
  );
}
