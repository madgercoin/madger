// Attach to the sole camera in an empty Universal 3D scene.
// Assign the exported JSON as a TextAsset and a URP/Lit material as litTemplate.
using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

[RequireComponent(typeof(Camera))]
public sealed class SunwellReplay : MonoBehaviour
{
    public TextAsset sunwell;
    public Material litTemplate;

    [Serializable] class Shape { public float[] positions, normals; public int[] indices; }
    [Serializable] class Part { public int id; public float[] p,s; public string color; public bool doubleSided; }
    [Serializable] class Pose { public float[] eye,target; public float fov; }
    [Serializable] class Dataset {
        public int version,width,height,warmup;
        public string fingerprint;
        public Shape[] meshes;
        public Part[] objects;
        public Pose[] poses;
    }
    [Serializable] class Result {
        public string engine,fingerprint;
        public int width,height,samples;
        public double medianMs,p95Ms,p99Ms,fps;
    }
    readonly List<UnityEngine.Object> owned=new List<UnityEngine.Object>();
    Dataset data;
    Camera view;
    int frame;
    double previous;
    double[] intervals;
    bool running;

    static Vector3 Reflect(float[] a,int i=0) => new Vector3(a[i],a[i+1],-a[i+2]);
    static Vector3[] Array3(float[] a) {
        var v=new Vector3[a.Length/3];
        for(int i=0;i<v.Length;i++) v[i]=Reflect(a,i*3);
        return v;
    }
    T Keep<T>(T o) where T:UnityEngine.Object { owned.Add(o); return o; }

    void Start(){
        if(!sunwell||!litTemplate||litTemplate.shader.name!="Universal Render Pipeline/Lit")
            throw new InvalidOperationException("Assign sunwell.json and an opaque URP/Lit material.");
        if(!(GraphicsSettings.currentRenderPipeline is UniversalRenderPipelineAsset urp) ||
           !Mathf.Approximately(urp.renderScale,1f))
            throw new InvalidOperationException("Requires active Universal RP at 1x render scale.");
        data=JsonUtility.FromJson<Dataset>(sunwell.text);
        if(data.version!=1 || data.poses.Length!=390 || data.warmup!=60)
            throw new InvalidOperationException("Unsupported camera dataset");
        view=GetComponent<Camera>();
        view.allowHDR=false; view.allowMSAA=false; view.allowDynamicResolution=false;
        view.orthographic=false; view.usePhysicalProperties=false;
        view.nearClipPlane=.1f; view.farClipPlane=360;
        view.clearFlags=CameraClearFlags.SolidColor;
        ColorUtility.TryParseHtmlString("#8faeb1",out Color sky);
        view.backgroundColor=sky;
        var extra=view.GetUniversalAdditionalCameraData();
        extra.renderPostProcessing=false; extra.renderShadows=false;
        extra.antialiasing=AntialiasingMode.None;
        RenderSettings.fog=false; RenderSettings.ambientMode=AmbientMode.Flat;
        ColorUtility.TryParseHtmlString("#dce9f1",out Color ambient);
        RenderSettings.ambientLight=ambient*.85f;
        var sun=Keep(new GameObject("Sunwell key")).AddComponent<Light>();
        sun.type=LightType.Directional; sun.intensity=2.65f;
        ColorUtility.TryParseHtmlString("#ffe3ba",out Color sunlight);
        sun.color=sunlight; sun.shadows=LightShadows.None;
        sun.transform.rotation=Quaternion.LookRotation(new Vector3(120,-150,65));
        var shapes=new Mesh[data.meshes.Length];
        for(int i=0;i<shapes.Length;i++){
            var m=data.meshes[i];
            // Mirror Z once. Reflection maps Three's counterclockwise front convention
            // to Unity's clockwise one. Keep the same indices and reflected normals.
            var mesh=Keep(new Mesh());
            mesh.vertices=Array3(m.positions); mesh.normals=Array3(m.normals);
            mesh.triangles=m.indices; mesh.RecalculateBounds();
            shapes[i]=mesh;
        }
        var materials=new Dictionary<string,Material>();
        foreach(var o in data.objects){
            string k=o.color+o.doubleSided;
            if(!materials.TryGetValue(k,out Material mat)){
                mat=Keep(new Material(litTemplate));
                if(!ColorUtility.TryParseHtmlString(o.color,out Color color))
                    throw new InvalidOperationException("Invalid surface colour");
                mat.SetColor("_BaseColor",color); mat.SetFloat("_Metallic",0); mat.SetFloat("_Smoothness",.1f);
                mat.SetFloat("_Cull",o.doubleSided?(float)CullMode.Off:(float)CullMode.Back);
                materials.Add(k,mat);
            }
            var obj=Keep(new GameObject("Surface "+o.id));
            obj.transform.position=Reflect(o.p);
            obj.transform.localScale=new Vector3(o.s[0],o.s[1],o.s[2]);
            obj.AddComponent<MeshFilter>().sharedMesh=shapes[o.id];
            var renderer=obj.AddComponent<MeshRenderer>();
            renderer.sharedMaterial=mat; renderer.shadowCastingMode=ShadowCastingMode.Off; renderer.receiveShadows=false;
            renderer.lightProbeUsage=LightProbeUsage.Off; renderer.reflectionProbeUsage=ReflectionProbeUsage.Off;
        }
        intervals=new double[data.poses.Length];
        frame=-data.warmup;running=true;Application.targetFrameRate=60;
    }
    void OnApplicationPause(bool paused){if(paused&&running) Abort();}
    void OnApplicationFocus(bool focused){if(!focused&&running) Abort();}
    void Abort(){running=false; Debug.LogError("Sunwell replay interrupted. Restart scene.");}
    void OnDestroy(){foreach(var o in owned) if(o) Destroy(o);}
    double Percentile(double q)=>intervals[(int)Math.Ceiling(intervals.Length*q)-1];
    void Update(){
        if(!running)return;
        if(view.pixelWidth!=data.width || view.pixelHeight!=data.height){
            Debug.LogError("Regenerate fixture for "+view.pixelWidth+" x "+view.pixelHeight);
            Abort(); return;
        }
        double now=Time.realtimeSinceStartupAsDouble;
        if(frame>0)intervals[frame-1]=(now-previous)*1000;
        previous=now;
        if(frame==data.poses.Length){
            running=false;
            double elapsed=0;
            foreach(double dt in intervals)elapsed+=dt;
            Array.Sort(intervals);
            var result=new Result{engine="Unity URP "+Application.unityVersion, fingerprint=data.fingerprint,
                width=view.pixelWidth,height=view.pixelHeight,samples=intervals.Length,
                medianMs=Percentile(.50),p95Ms=Percentile(.95),p99Ms=Percentile(.99),
                fps=1000*intervals.Length/elapsed};
            Debug.Log("SUNWELL_RESULT "+JsonUtility.ToJson(result));return;
        }
        var pose=data.poses[frame<0?frame+data.warmup:frame];
        view.transform.position=Reflect(pose.eye); view.transform.LookAt(Reflect(pose.target));
        view.fieldOfView=pose.fov;
        frame++;
    }
}
