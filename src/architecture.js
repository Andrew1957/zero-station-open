/* Original, metre-scaled coastal service architecture. Solid walls are assembled
   around real openings; glazing, doors, structure and interiors have depth. */
(function(){
  'use strict';
  window.createArchitecture=function(THREE,root,kit,hooks={}){
    const V=THREE.Vector3;
    const plaster=kit.material('plaster','#ece9e1',{roughness:.9,metalness:.01,bumpScale:.025});
    const brick=kit.material('brick','#e9e4da',{roughness:.9,metalness:.01,bumpScale:.045});
    const concrete=kit.material('concrete','#dce1da',{roughness:.86,metalness:.02});
    const corrugated=kit.material('corrugated','#91a0a2',{roughness:.56,metalness:.5});
    const roofMat=kit.material('corrugated','#727f80',{roughness:.58,metalness:.55});
    const steel=kit.material('painted','#53666c',{roughness:.54,metalness:.58});
    const dark=kit.material('painted','#344149',{roughness:.67,metalness:.3});
    const aluminum=kit.material('metal','#abb7b6',{roughness:.32,metalness:.8});
    const timber=kit.material('painted','#78685a',{roughness:.85,metalness:.02});
    const glass=kit.material('glass','#bdd0d6',{roughness:.14,metalness:.35,transparent:true,opacity:.72});
    const interior=new THREE.MeshStandardMaterial({color:'#283438',roughness:.95});
    const blind=new THREE.MeshStandardMaterial({color:'#c0bbab',roughness:.95});
    const matBox=new THREE.Box3(),position=new V(),direction=new V(),quaternion=new THREE.Quaternion();

    function group(x=0,y=0,z=0,parent=root){const g=new THREE.Group();g.position.set(x,y,z);parent.add(g);return g;}
    function box(parent,x,y,z,w,h,d,mat,collision=false,shadow=true){
      const tile=mat.userData?.surfaceKind?(kit.tileMeters?.(mat.userData.surfaceKind)||2):2;
      const m=new THREE.Mesh(kit.boxGeometry(w,h,d,tile),mat);m.position.set(x,y,z);m.castShadow=shadow;m.receiveShadow=true;parent.add(m);
      if(collision){m.updateWorldMatrix(true,false);matBox.setFromObject(m);const a=matBox.min,b=matBox.max;if(a.y<.46)hooks.collider?.((a.x+b.x)/2,(a.z+b.z)/2,b.x-a.x,b.z-a.z,b.y,m);else hooks.occluder?.(m);}
      return m;
    }
    function panel(parent,x,y,z,w,h,mat){const tile=mat.userData?.surfaceKind?(kit.tileMeters?.(mat.userData.surfaceKind)||2):2;const m=new THREE.Mesh(kit.planeGeometry(w,h,tile),mat);m.position.set(x,y,z);m.receiveShadow=true;parent.add(m);return m;}
    function beam(parent,a,b,w,mat=steel){direction.set(b[0]-a[0],b[1]-a[1],b[2]-a[2]);const m=box(parent,(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2,w,direction.length(),w,mat,false,w>.15);m.quaternion.setFromUnitVectors(new V(0,1,0),direction.normalize());return m;}
    function tube(parent,a,b,r=.055,mat=aluminum){direction.set(b[0]-a[0],b[1]-a[1],b[2]-a[2]);const m=new THREE.Mesh(new THREE.CylinderGeometry(r,r,direction.length(),8),mat);m.position.set((a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2);m.quaternion.setFromUnitVectors(new V(0,1,0),direction.normalize());m.castShadow=r>.08;parent.add(m);return m;}
    function badge(parent,text,x,y,z,w=1.1,h=.28,bg='#e2dfcf',fg='#35434a'){
      const c=document.createElement('canvas');c.width=512;c.height=128;const cx=c.getContext('2d');cx.fillStyle=bg;cx.fillRect(0,0,512,128);cx.fillStyle=fg;cx.font='700 62px Arial';cx.textAlign='center';cx.textBaseline='middle';cx.fillText(text,256,67);
      const texture=new THREE.CanvasTexture(c);texture.colorSpace=THREE.SRGBColorSpace;const mat=new THREE.MeshStandardMaterial({map:texture,roughness:.72,metalness:.1});mat.userData={softTexture:true,decal:true};
      const m=new THREE.Mesh(new THREE.PlaneGeometry(w,h),mat);m.position.set(x,y,z);parent.add(m);return m;
    }
    function windowUnit(parent,x,bottom,z,w,h,withBlind=false){
      // Opening extends through 30cm masonry. The glass sits 17cm inside it.
      box(parent,x,bottom+h/2,z-.28,w,h,.04,interior,false,false);
      if(withBlind)box(parent,x,bottom+h*.78,z-.24,w*.94,h*.38,.025,blind,false,false);
      const pane=box(parent,x,bottom+h/2,z-.16,w-.09,h-.09,.025,glass,false,false);hooks.occluder?.(pane);
      for(const side of[-1,1])box(parent,x+side*w/2,bottom+h/2,z-.06,.055,h+.1,.27,aluminum,false);
      for(const y of[bottom,bottom+h])box(parent,x,y,z-.06,w+.12,.065,.27,aluminum,false);
      box(parent,x,bottom+h/2,z-.03,.035,h,.065,aluminum,false,false);
      box(parent,x,bottom-.07,z+.025,w+.25,.12,.49,concrete,false);
    }
    function door(parent,x,z,color=steel){
      const leaf=box(parent,x,1.06,z-.33,.94,2.08,.065,color,true);
      box(parent,x+.36,1.01,z-.27,.025,.18,.055,aluminum,false,false);
      for(const side of[-1,1])box(parent,x+side*.53,1.1,z-.12,.10,2.2,.34,concrete,true);
      box(parent,x,2.22,z-.12,1.17,.13,.34,concrete,false);
      box(parent,x,.055,z-.14,1.12,.11,.62,concrete,false);
      badge(parent,'PERSONNEL',x,2.55,z+.02,1.25,.20);
    }
    function frontPanels(parent,width,z,lower,upper,openings,mat,thickness=.30){
      const sorted=openings.slice().sort((a,b)=>a.x-b.x);let edge=-width/2;
      for(const o of sorted){const left=o.x-o.w/2;if(left>edge)box(parent,(edge+left)/2,(lower+upper)/2,z-thickness/2,left-edge,upper-lower,thickness,mat,lower<.4);edge=o.x+o.w/2;}
      if(edge<width/2)box(parent,(edge+width/2)/2,(lower+upper)/2,z-thickness/2,width/2-edge,upper-lower,thickness,mat,lower<.4);
    }
    function roof(parent,w,d,wallHeight,rise){
      const slope=Math.hypot(w/2+.35,rise),angle=Math.atan2(rise,w/2+.35);
      for(const side of[-1,1]){const slab=box(parent,side*(w/4+.175),wallHeight+rise/2,0,slope,.13,d+.85,roofMat,false);slab.rotation.z=-side*angle;}
      tube(parent,[0,wallHeight+rise+.08,-d/2-.5],[0,wallHeight+rise+.08,d/2+.5],.095,aluminum);
      for(const side of[-1,1]){
        tube(parent,[side*(w/2+.35),wallHeight-.03,-d/2-.45],[side*(w/2+.35),wallHeight-.03,d/2+.45],.085,aluminum);
        tube(parent,[side*(w/2+.28),wallHeight-.03,d/2+.3],[side*(w/2+.28),.1,d/2+.3],.065,aluminum);
      }
      for(const z of[-d/2,d/2]){
        const positions=new Float32Array([-w/2,wallHeight,z,w/2,wallHeight,z,0,wallHeight+rise,z]);
        const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(positions,3));g.setAttribute('uv',new THREE.Float32BufferAttribute([0,0,w/2,0,w/4,rise/2],2));g.computeVertexNormals();
        const mat=corrugated.clone();mat.side=THREE.DoubleSide;const m=new THREE.Mesh(g,mat);m.castShadow=true;parent.add(m);
      }
    }
    function dockInterior(parent,x,z,w,h,depth=2.8){
      const back=box(parent,x,h/2,z-depth,w,h,.25,interior,true);hooks.occluder?.(back);
      for(const side of[-1,1])box(parent,x+side*(w/2-.1),h/2,z-depth/2,.2,h,depth,concrete,true);
      box(parent,x,.035,z-depth/2,w,.07,depth,concrete,false);
      box(parent,x,h-.25,z-.13,w,.5,.18,corrugated,false);
      box(parent,x,h+.05,z-.04,w+.34,.18,.46,aluminum,false);
      // Ceiling beams, slatted pallet and a workbench remain visibly behind the opening.
      beam(parent,[x-w/2,h-.65,z-1],[x+w/2,h-.65,z-1],.14,steel);
      box(parent,x+w*.2,.8,z-depth+.65,w*.43,1.6,.75,dark,false);
      for(let i=0;i<4;i++)box(parent,x-w*.22+i*.18,.08,z-depth+.7,.12,.13,1.05,timber,false,false);
      for(const side of[-1,1])box(parent,x+side*w/2,.85,z+.13,.17,1.7,.23,dark,true);
    }
    function warehouse(spec){
      const{x,z,w,d}=spec,h=spec.h||6.1,g=group(x,0,z),front=d/2;
      hooks.contact?.(x,z,w,d,.85);
      const openings=spec.single?[{x:-w*.12,w:Math.min(4.4,w*.47)},{x:w*.34,w:1.12}]:[{x:-w*.23,w:5.1},{x:w*.22,w:4.3}];
      const bayHeight=spec.single?3.1:4.05;
      frontPanels(g,w,front,0,bayHeight,openings,brick);
      box(g,0,(bayHeight+h)/2,front-.15,w,h-bayHeight,.3,corrugated,false);
      box(g,0,h/2,-front+.15,w,h,.3,corrugated,true);
      for(const side of[-1,1]){
        box(g,side*(w/2-.15),.65,0,.3,1.3,d,brick,true);
        box(g,side*(w/2-.15),(h+1.3)/2,0,.3,h-1.3,d,corrugated,true);
      }
      for(let i=0;i<openings.length;i++){
        const o=openings[i];if(spec.single&&i===1)door(g,o.x,front);else dockInterior(g,o.x,front,o.w,bayHeight);
      }
      // Foundations and load-bearing frame follow real 3–4m structural bays.
      for(const side of[-1,1])box(g,side*(w/2+.05),.20,0,.40,.40,d+.15,concrete,true);
      for(const xx of[-w/2+.18,0,w/2-.18])box(g,xx,h/2,front-.4,.16,h,.2,steel,false);
      for(const zz of[-d/2+.5,0,d/2-.55]){
        beam(g,[-w/2,h-.15,zz],[w/2,h-.15,zz],.16);
        beam(g,[-w/2,h-.15,zz],[0,h+1.25,zz],.14);beam(g,[w/2,h-.15,zz],[0,h+1.25,zz],.14);
        for(let xx=-w/2+2;xx<w/2;xx+=3)beam(g,[xx,h-.15,zz],[xx-1,h+.8,zz],.08,aluminum);
      }
      roof(g,w,d,h,spec.single?1.05:1.55);
      for(const side of[-1,1]){
        const post=box(g,side*(w/2-.35),h*.7,front+.12,.10,h*.52,.15,aluminum,false);
        badge(g,side<0?'LOADING BAY':'SERVICE',side*w*.24,bayHeight+.55,front+.02,2.15,.38);
      }
      box(g,0,.06,front+.5,w+.5,.12,1.1,concrete,false);
      badge(g,spec.label||'COASTAL MAINTENANCE',0,h-.35,front+.04,Math.min(w*.62,8),.42);
      hooks.lamp?.(x-w*.23,bayHeight+.12,z+front+.2,1.25,'#eee5ce');
      return{group:g,height:h+1.55};
    }
    function windowFacade(parent,w,h,floors,frontZ){
      const floorHeight=h/floors,count=Math.max(2,Math.round(w/3.5)),windowWidth=Math.min(2.4,(w-.9*(count+1))/count),spacing=w/count;
      for(let floor=0;floor<floors;floor++){
        const base=floor*floorHeight,bottom=base+.95,top=base+2.47;
        box(parent,0,(base+bottom)/2,frontZ-.16,w,bottom-base,.32,floor?plaster:brick,floor===0);
        box(parent,0,(top+base+floorHeight)/2,frontZ-.16,w,base+floorHeight-top,.32,plaster,false);
        const openings=[];for(let i=0;i<count;i++)openings.push({x:-w/2+spacing*(i+.5),w:windowWidth});
        frontPanels(parent,w,frontZ,bottom,top,openings,plaster);
        openings.forEach((o,i)=>windowUnit(parent,o.x,bottom,frontZ,o.w,top-bottom,(i+floor)%3===0));
        box(parent,0,base+floorHeight-.03,frontZ+.035,w+.1,.14,.20,concrete,false);
      }
    }
    function office(spec){
      const{x,z,w,d}=spec,h=7.05,g=group(x,0,z),front=d/2;
      hooks.contact?.(x,z,w,d,.9);
      windowFacade(g,w,h,2,front);
      const west=group(-w/2,0,0,g);west.rotation.y=-Math.PI/2;windowFacade(west,d,h,2,0);
      box(g,w/2-.15,h/2,0,.3,h,d,brick,true);box(g,0,h/2,-d/2+.15,w,h,.3,brick,true);
      box(g,0,h+.08,0,w+.35,.22,d+.35,concrete,false);
      for(const side of[-1,1]){box(g,side*(w/2+.06),h+.39,0,.22,.55,d+.4,plaster,false);box(g,0,h+.39,side*(d/2+.06),w+.4,.55,.22,plaster,false);}
      // Ground-floor entrance vestibule projects forward from the main facade.
      const entry=group(w*.28,0,front+1.0,g),ew=3.25,ed=2.3,eh=3.05;
      frontPanels(entry,ew,ed/2,0,2.22,[{x:0,w:1.12}],plaster);box(entry,0,2.65,ed/2-.15,ew,.84,.3,plaster,false);
      for(const side of[-1,1])box(entry,side*(ew/2-.15),eh/2,0,.3,eh,ed,plaster,true);
      door(entry,0,ed/2,dark);box(entry,0,eh+.12,0,ew+.6,.18,ed+.55,concrete,false);
      badge(entry,'OPERATIONS',0,2.63,ed/2+.025,2.6,.26);
      // Stair/mechanical headhouse, service duct and guarded roof plant.
      const stair=box(g,w*.25,h+1.1,-d*.25,w*.32,2.2,d*.34,plaster,false);
      box(g,w*.25,h+2.25,-d*.25,w*.36,.13,d*.38,concrete,false);
      box(g,-w*.23,h+.65,-d*.15,2.2,1.15,2.5,corrugated,false);
      box(g,-w*.23,h+1.26,-d*.15,2.35,.12,2.6,dark,false);
      tube(g,[-w*.23,h+.75,-d*.15],[-w*.23,h+.75,d*.28],.28,aluminum);
      for(const side of[-1,1])tube(g,[side*(w/2+.12),h+.35,front-.3],[side*(w/2+.12),.1,front-.3],.065,aluminum);
      hooks.lamp?.(x+w*.28,2.95,z+front+2.25,1.3,'#eee6d5');
      return{group:g,height:h+2.4};
    }
    function radioMast(spec){
      const{x,z}=spec,g=group(x,0,z),height=23;
      hooks.contact?.(x,z,4.2,4.2,.75);
      const feet=[[-1.7,0,1.1],[1.7,0,1.1],[0,0,-1.7]];
      for(const p of feet){box(g,p[0],.25,p[2],.9,.5,.9,concrete,true);beam(g,p,[p[0]*.24,height,p[2]*.24],.18,aluminum);}
      for(let level=1;level<=7;level++){
        const y=level*2.8,scale=1-y/height*.76;
        for(let side=0;side<3;side++){
          const a=feet[side],b=feet[(side+1)%3],lo=y-2.8,sl=1-lo/height*.76;
          beam(g,[a[0]*scale,y,a[2]*scale],[b[0]*scale,y,b[2]*scale],.08,aluminum);
          beam(g,[a[0]*sl,lo,a[2]*sl],[b[0]*scale,y,b[2]*scale],.065,aluminum);
        }
      }
      tube(g,[0,height,0],[0,height+3.5,0],.045,aluminum);
      for(const [y,turn]of[[10.5,.2],[16,-.7]]){
        const dish=group(.65,y,.25,g);dish.rotation.y=turn;dish.rotation.x=-.12;
        const vertices=[],uv=[],index=[],rings=7,segs=28,radius=1.05;
        vertices.push(0,0,-.26);uv.push(.5,.5);
        for(let r=1;r<=rings;r++)for(let i=0;i<segs;i++){const a=i/segs*Math.PI*2,q=r/rings;vertices.push(Math.cos(a)*radius*q,Math.sin(a)*radius*q,q*q*.28-.26);uv.push(.5+Math.cos(a)*q*.5,.5+Math.sin(a)*q*.5);}
        for(let i=0;i<segs;i++)index.push(0,1+i,1+(i+1)%segs);
        for(let r=0;r<rings-1;r++)for(let i=0;i<segs;i++){const a=1+r*segs+i,b=1+r*segs+(i+1)%segs,c=a+segs,d=b+segs;index.push(a,c,b,b,c,d);}
        const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geo.setIndex(index);geo.computeVertexNormals();const dm=plaster.clone();dm.side=THREE.DoubleSide;const m=new THREE.Mesh(geo,dm);dish.add(m);
        const rim=new THREE.Mesh(new THREE.TorusGeometry(radius,.025,5,28),aluminum);rim.position.z=.02;dish.add(rim);
        for(const a of[0,2.09,4.18])beam(dish,[Math.cos(a)*radius*.88,Math.sin(a)*radius*.88,0],[0,0,.7],.022,aluminum);
        box(dish,0,0,.74,.16,.16,.24,dark,false,false);
      }
      const beacon=new THREE.Mesh(new THREE.SphereGeometry(.065,8,6),new THREE.MeshBasicMaterial({color:'#d7593c'}));beacon.position.set(0,height+3.55,0);g.add(beacon);
      return{group:g,height:height+3.6};
    }
    return{warehouse,office,serviceShed:spec=>warehouse({...spec,single:true,h:spec.h||3.9}),radioMast,materials:{plaster,brick,concrete,corrugated,roofMat,steel,dark,aluminum}};
  };
})();
